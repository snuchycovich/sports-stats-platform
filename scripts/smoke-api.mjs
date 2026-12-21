import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { dirname, join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = join(root, "apps", "api", "dist", "main.js");
const label = relative(root, entry);
const STARTUP_TIMEOUT_MS = 15_000;
const STOP_TIMEOUT_MS = 5000;

class SmokeFailure extends Error {
  constructor(message, output) {
    super(message);
    this.output = output;
  }
}

// Throws, so that the checks can clean up after themselves before the process exits.
const fail = (message, output = "") => {
  throw new SmokeFailure(message, output);
};

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const main = async () => {
  if (!existsSync(entry)) {
    fail(`${label} does not exist; run pnpm build first`);
  }

  // An invalid configuration must stop the process with exit code 1 and name the variable.
  const invalid = spawnSync(process.execPath, [entry], {
    env: { ...process.env, PORT: "not-a-port" },
    encoding: "utf8",
    timeout: STARTUP_TIMEOUT_MS,
  });
  const invalidOutput = `${invalid.stdout}${invalid.stderr}`;
  if (invalid.status !== 1) {
    const outcome =
      invalid.status === null
        ? `was stopped (${invalid.signal})`
        : `exited with code ${invalid.status}`;
    fail(`${label} ${outcome} with PORT=not-a-port, expected exit code 1`, invalidOutput);
  }
  if (!invalidOutput.includes("PORT")) {
    fail(`${label} exited without reporting the invalid PORT`, invalidOutput);
  }
  console.log(`ok   smoke-api: ${label} exited with code 1 on an invalid PORT`);

  // A database in the caller's environment must not leak into the run without one.
  const { DATABASE_URL: _url, DATABASE_SCHEMA: _schema, ...baseEnv } = process.env;

  /**
   * Starts the built API with the given variables, waits for GET /health, then stops it with
   * SIGTERM. `verify` runs while the API is up. Returns the health status.
   */
  const runApi = async (extraEnv, verify = async () => {}) => {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}/health`;
    const child = spawn(process.execPath, [entry], {
      env: { ...baseEnv, ...extraEnv, PORT: String(port) },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));

    let exit;
    const exited = new Promise((resolve) => {
      child.once("exit", (code, signal) => {
        exit = signal === null ? `code ${code}` : `signal ${signal}`;
        resolve();
      });
    });

    const deadline = Date.now() + STARTUP_TIMEOUT_MS;

    // Polls until the server answers, the process exits, or the deadline passes.
    const waitForHealth = async () => {
      if (exit !== undefined || Date.now() >= deadline) {
        return undefined;
      }
      try {
        return (await fetch(url)).status;
      } catch {
        await delay(100);
        return waitForHealth();
      }
    };

    const status = await waitForHealth();

    if (exit !== undefined) {
      fail(`${label} exited with ${exit} before answering GET /health`, output);
    }
    if (status === 200) {
      await verify(output);
    }

    child.kill("SIGTERM");
    await Promise.race([exited, delay(STOP_TIMEOUT_MS)]);
    if (exit === undefined) {
      child.kill("SIGKILL");
      fail(`${label} did not stop within ${STOP_TIMEOUT_MS} ms of SIGTERM`, output);
    }

    if (status === undefined) {
      fail(`${label} did not answer GET ${url} within ${STARTUP_TIMEOUT_MS} ms`, output);
    }
    if (status !== 200) {
      fail(`GET ${url} returned ${status}, expected 200`, output);
    }
  };

  await runApi({});
  console.log(`ok   smoke-api: ${label} answered GET /health with 200 and stopped`);

  // With a database, the built API must migrate its schema at startup. The migration files must
  // be found from the bundle, which a source-tree test cannot check.
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl === undefined || databaseUrl === "") {
    if (process.env.CI) {
      fail("DATABASE_URL must be set in CI: the database smoke test cannot be skipped.");
    }
    console.log("skip smoke-api: DATABASE_URL is not set, so the database startup is not checked");
  } else {
    const { Pool } = createRequire(join(root, "apps", "api", "package.json"))("pg");
    const schema = `smoke_${randomUUID().replaceAll("-", "")}`;
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      await pool.query(`CREATE SCHEMA "${schema}"`);
      await runApi({ DATABASE_URL: databaseUrl, DATABASE_SCHEMA: schema }, async () => {
        const { rows } = await pool.query(
          "SELECT table_name FROM information_schema.tables WHERE table_schema = $1",
          [schema],
        );
        const tables = rows.map((row) => row.table_name);
        if (!tables.includes("games") || !tables.includes("command_receipts")) {
          fail(
            `${label} did not create its tables in schema ${schema}; found: ${tables.join(", ")}`,
          );
        }
      });
      console.log(
        `ok   smoke-api: ${label} migrated its schema at startup and answered GET /health`,
      );
    } finally {
      await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await pool.end();
    }
  }
};

try {
  await main();
} catch (error) {
  if (!(error instanceof SmokeFailure)) {
    throw error;
  }
  console.error(`FAIL smoke-api: ${error.message}`);
  if (error.output.trim() !== "") {
    console.error(`--- ${label} output ---\n${error.output.trim()}`);
  }
  process.exit(1);
}
