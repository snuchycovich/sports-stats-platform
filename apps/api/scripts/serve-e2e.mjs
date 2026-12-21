import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const apiDirectory = fileURLToPath(new URL("../", import.meta.url));
const databaseUrl =
  process.env["DATABASE_URL"] ?? "postgres://stats:stats@localhost:5432/stats_test";
const schema = `e2e_${randomUUID().replaceAll("-", "")}`;
const pool = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 });
const temp = await mkdtemp(join(tmpdir(), "statika-e2e-"));

let api;
let createdSchema = false;
let stopping = false;
const stop = () => {
  stopping = true;
  api?.kill("SIGTERM");
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

try {
  const [reference] = JSON.parse(
    await readFile(join(apiDirectory, "prepared-games.example.json"), "utf8"),
  );
  const preparedGames = join(temp, "prepared-games.json");
  const gameIds = [
    "ref-game-vertical-slice-phone",
    "ref-game-vertical-slice-tablet",
    "ref-game-vertical-slice",
  ];
  const games = gameIds.map((gameId) => ({ ...reference, setup: { ...reference.setup, gameId } }));
  await writeFile(preparedGames, JSON.stringify(games));
  await pool.query(`CREATE SCHEMA "${schema}"`);
  createdSchema = true;

  if (!stopping) {
    api = spawn(process.execPath, ["dist/main.js"], {
      cwd: apiDirectory,
      env: {
        ...process.env,
        HOST: "127.0.0.1",
        PORT: process.env["PORT"] ?? "4174",
        DATABASE_URL: databaseUrl,
        DATABASE_SCHEMA: schema,
        PREPARED_GAMES_FILE: preparedGames,
        SHUTDOWN_TIMEOUT_MS: "1000",
      },
      stdio: "inherit",
    });
    const code = await new Promise((resolve, reject) => {
      api.once("error", reject);
      api.once("exit", resolve);
    });
    if (!stopping) {
      process.exitCode = code ?? 1;
    }
  }
} finally {
  try {
    if (createdSchema) {
      await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
    }
  } finally {
    await Promise.all([pool.end(), rm(temp, { recursive: true, force: true })]);
  }
}
