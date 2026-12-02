import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = join(root, "apps", "api", "dist", "main.js");
const label = relative(root, entry);
const STARTUP_TIMEOUT_MS = 15_000;
const STOP_TIMEOUT_MS = 5000;

const fail = (message, output = "") => {
  console.error(`FAIL smoke-api: ${message}`);
  if (output.trim() !== "") {
    console.error(`--- ${label} output ---\n${output.trim()}`);
  }
  process.exit(1);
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

const port = await freePort();
const url = `http://127.0.0.1:${port}/health`;
const child = spawn(process.execPath, [entry], {
  env: { ...process.env, PORT: String(port) },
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
console.log(`ok   smoke-api: ${label} answered GET /health with 200 and stopped`);
