import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Controller, Get, Module } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import type { ContractIssue, GamePackage } from "@stats/contracts";
import { referenceGameSetup } from "@stats/test-fixtures";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import { AppModule } from "./app";
import { bootstrap } from "./bootstrap";
import { loadConfig } from "./config/config";
import { describeWithDatabase, useTestDatabase } from "./persistence/test-database";

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
};

/** Reserves a free port; PORT=0 is not a valid configuration. */
const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      server.close(() => resolve(port));
    });
  });

type Gate = { readonly open: () => void; readonly opened: Promise<void> };

const createGate = (): Gate => {
  let open = (): void => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
};

let entered = createGate();
let release = createGate();

@Controller("slow")
class SlowController {
  @Get()
  async slow(): Promise<{ readonly done: true }> {
    entered.open();
    await release.opened;
    return { done: true };
  }
}

@Module({ imports: [AppModule], controllers: [SlowController] })
class SlowAppModule {}

const refused = { cause: { code: "ECONNREFUSED" } };

let running: INestApplication | undefined;

beforeEach(() => {
  entered = createGate();
  release = createGate();
});

afterEach(async () => {
  release.open();
  await running?.close();
  running = undefined;
});

describe("bootstrap", () => {
  it("takes an environment record and resolves to an app or config issues", () => {
    expectTypeOf(bootstrap).parameter(0).toEqualTypeOf<Record<string, string | undefined>>();
    expectTypeOf(bootstrap).returns.resolves.toEqualTypeOf<
      | { readonly ok: true; readonly app: INestApplication; readonly url: string }
      | { readonly ok: false; readonly issues: readonly ContractIssue[] }
    >();
  });

  describe("with an invalid environment", () => {
    it("returns the config issues and listens on nothing", async () => {
      const port = await freePort();
      const env = deepFreeze({ HOST: "127.0.0.1", PORT: String(port), LOG_LEVEL: "loud" });
      const expected = loadConfig(env);

      const result = await bootstrap(env);

      expect(expected.ok).toBe(false);
      expect(result).toStrictEqual({ ok: false, issues: expected.ok ? [] : expected.issues });
      await expect(fetch(`http://127.0.0.1:${port}/health`)).rejects.toMatchObject(refused);
    });

    it("returns the same JSON-safe issues for the same environment", async () => {
      const env = deepFreeze({ PORT: "abc", LOG_LEVEL: "loud", SHUTDOWN_TIMEOUT_MS: "-1" });

      const first = await bootstrap(env);
      const second = await bootstrap(env);

      expect(second).toStrictEqual(first);
      expect(JSON.parse(JSON.stringify(first))).toStrictEqual(first);
    });
  });

  describe("with a valid environment", () => {
    it("listens on the configured host and port and answers /health", async () => {
      const port = await freePort();
      const env = deepFreeze({ HOST: "127.0.0.1", PORT: String(port), LOG_LEVEL: "error" });

      const result = await bootstrap(env);
      if (result.ok) {
        running = result.app;
      }

      expect(result).toMatchObject({ ok: true, url: `http://127.0.0.1:${port}` });
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ status: "ok" });
    });
  });

  describe("close()", () => {
    it("lets an in-flight request complete, then refuses new connections", async () => {
      const port = await freePort();
      const env = deepFreeze({ HOST: "127.0.0.1", PORT: String(port), LOG_LEVEL: "error" });
      const result = await bootstrap(env, SlowAppModule);
      if (!result.ok) {
        throw new Error("bootstrap failed with a valid environment");
      }
      running = result.app;

      const inFlight = fetch(`${result.url}/slow`);
      await entered.opened;
      const closing = result.app.close();
      release.open();

      const response = await inFlight;
      expect(response.status).toBe(200);
      expect(await response.json()).toStrictEqual({ done: true });
      await closing;
      running = undefined;
      await expect(fetch(`${result.url}/health`)).rejects.toMatchObject(refused);
    });

    it("finishes within SHUTDOWN_TIMEOUT_MS even if a request never completes", async () => {
      const shutdownTimeoutMs = 300;
      const port = await freePort();
      const env = deepFreeze({
        HOST: "127.0.0.1",
        PORT: String(port),
        LOG_LEVEL: "error",
        SHUTDOWN_TIMEOUT_MS: String(shutdownTimeoutMs),
      });
      const result = await bootstrap(env, SlowAppModule);
      if (!result.ok) {
        throw new Error("bootstrap failed with a valid environment");
      }
      running = result.app;

      const stuck = fetch(`${result.url}/slow`).catch((error: unknown) => error);
      await entered.opened;
      const started = performance.now();
      await result.app.close();
      const elapsed = performance.now() - started;
      running = undefined;

      // A small margin covers timer scheduling.
      expect(elapsed).toBeLessThan(shutdownTimeoutMs + 200);
      await expect(fetch(`${result.url}/health`)).rejects.toMatchObject(refused);
      release.open();
      await stuck;
    });
  });
});

describeWithDatabase("bootstrap with a database", (databaseUrl) => {
  const admin = useTestDatabase(databaseUrl);
  const schema = `${admin.schema}_bootstrap`;
  const preparedGame: GamePackage = { setup: referenceGameSetup, gameRevision: 3 };
  let folder = "";

  beforeEach(async () => {
    await admin.pool().query(`CREATE SCHEMA "${schema}"`);
    folder = await mkdtemp(join(tmpdir(), "stats-games-"));
    await writeFile(join(folder, "games.json"), JSON.stringify([preparedGame]));
  });

  afterEach(async () => {
    await running?.close();
    running = undefined;
    await rm(folder, { recursive: true, force: true });
    await admin.pool().query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  });

  it("migrates the configured schema, prepares the games of the file there, and serves them", async () => {
    const port = await freePort();
    const env = deepFreeze({
      HOST: "127.0.0.1",
      PORT: String(port),
      LOG_LEVEL: "error",
      DATABASE_URL: databaseUrl,
      DATABASE_SCHEMA: schema,
      PREPARED_GAMES_FILE: join(folder, "games.json"),
    });

    const result = await bootstrap(env);
    if (result.ok) {
      running = result.app;
    }

    expect(result.ok).toBe(true);
    const response = await fetch(
      `http://127.0.0.1:${port}/games/${referenceGameSetup.gameId}/package`,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ gameRevision: 3 });
    const { rows } = await admin
      .pool()
      .query(`SELECT game_id, revision FROM "${schema}"."games" ORDER BY game_id`);
    expect(rows).toStrictEqual([{ game_id: referenceGameSetup.gameId, revision: 3 }]);
  });
});
