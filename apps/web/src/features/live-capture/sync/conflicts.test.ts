import "fake-indexeddb/auto";
import type { CaptureCommand, GamePackage } from "@stats/contracts";
import { PROTOTYPE_RULESET, calculateGame } from "@stats/domain";
import type { PlayDraft, PlayRevision } from "@stats/domain";
import { referenceGameBeforeCorrection, referenceGameSetup } from "@stats/test-fixtures";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import type { CaptureService } from "../capture-service";
import { openCaptureStore } from "../dexie-capture-service";
import type { CaptureStore } from "../dexie-capture-service";
import { syncOutbox } from "./send-pending-commands";

const gameId = referenceGameSetup.gameId;
const gamePackage: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const rushDraft = (yards: number): PlayDraft => ({
  family: "rush",
  period: 1,
  ballCarrier: { kind: "identified", playerId: "home-22" },
  yards,
});

/** A play revision that the server holds, written by another device. */
const serverPlay = referenceGameBeforeCorrection[0];
if (serverPlay === undefined) {
  throw new Error("The fixture has no plays");
}

let databaseCount = 0;
const openStores: CaptureStore[] = [];
const databaseNames: string[] = [];

afterEach(async () => {
  for (const store of openStores.splice(0)) {
    store.close();
  }
  for (const name of databaseNames.splice(0)) {
    await Dexie.delete(name);
  }
});

const openStoreNamed = async (databaseName: string): Promise<CaptureStore> => {
  let commands = 0;
  const store = await openCaptureStore({
    databaseName,
    deviceId: "tablet-01",
    newCommandId: () => `cmd-${String(++commands).padStart(4, "0")}`,
    now: () => "2026-12-03T18:30:00.000Z",
  });
  openStores.push(store);
  return store;
};

/** A prepared game with server state at revision 1, so that a run starts with the upload. */
const openPreparedStore = async (): Promise<{
  readonly store: CaptureStore;
  readonly databaseName: string;
  readonly service: CaptureService;
}> => {
  const databaseName = `conflicts-test-${++databaseCount}`;
  databaseNames.push(databaseName);
  const store = await openStoreNamed(databaseName);
  await store.prepareGame(gamePackage);
  await store.saveServerState({ gameId, cursor: "opaque-cursor-1", gameRevision: 1, plays: [] });
  const service = await store.openCaptureService(gameId);
  if (service === undefined) {
    throw new Error("Expected the prepared game to be available");
  }
  return { store, databaseName, service };
};

/** Reopens the local database, as a page reload does. */
const reopen = async (store: CaptureStore, databaseName: string): Promise<CaptureStore> => {
  store.close();
  return openStoreNamed(databaseName);
};

const captureThreePlays = async (service: CaptureService): Promise<void> => {
  await service.savePlay(rushDraft(4));
  await service.savePlay(rushDraft(7));
  await service.savePlay(rushDraft(2));
};

type ServerError = { readonly code: string; readonly message: string } & Readonly<
  Record<string, unknown>
>;
type Answer = { readonly status: number; readonly error?: ServerError; readonly revision?: number };

/** A fake API that answers each create or correction with the next scripted answer. */
const createApi = (answers: readonly Answer[]) => {
  let creates = 0;
  const log: string[] = [];
  const bodies: string[] = [];
  const fetchFake = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (init?.method !== "POST" && init?.method !== "PUT") {
      log.push(String(input).includes("/snapshot") ? "GET snapshot" : "GET changes");
      return new Response("{}", { status: 404 });
    }
    log.push(`${init.method} ${new Headers(init.headers).get("idempotency-key")}`);
    bodies.push(String(init.body));
    const answer = answers[creates++] ?? { status: 201, revision: 99 };
    return new Response(
      answer.error === undefined ? "{}" : JSON.stringify({ error: answer.error }),
      {
        status: answer.status,
        headers: {
          "content-type": "application/json",
          ...(answer.revision === undefined ? {} : { "x-game-revision": String(answer.revision) }),
        },
      },
    );
  };
  return { fetch: fetchFake, log, bodies };
};

const run = (store: CaptureStore, api: { readonly fetch: typeof fetch }) =>
  syncOutbox({ store, gameId, apiBaseUrl: "/api", fetch: api.fetch });

const commandOf = async (store: CaptureStore, commandId: string): Promise<CaptureCommand> => {
  const row = (await store.database.outbox.get(commandId)) as
    | { readonly command: CaptureCommand }
    | undefined;
  if (row === undefined) {
    throw new Error(`Expected the command ${commandId}`);
  }
  return row.command;
};

const pendingIds = async (store: CaptureStore): Promise<readonly string[]> =>
  (await store.listPendingCommands(gameId)).map(({ commandId }) => commandId);

const staleGameRevision: ServerError = {
  code: "stale_game_revision",
  message: "The game has a newer revision than the expected one.",
  current: { gameRevision: 5 },
};

describe("a command that the server refuses", () => {
  it.each([
    { name: "a stale game revision", status: 409, error: staleGameRevision, kind: "conflict" },
    {
      name: "a reused idempotency key",
      status: 422,
      error: {
        code: "idempotency_key_reused",
        message: "The Idempotency-Key was already used with different content.",
      },
      kind: "rejected",
    },
    {
      name: "an invalid payload",
      status: 400,
      error: {
        code: "invalid_payload",
        message: "The request payload is invalid.",
        details: [{ path: ["observation"], code: "invalid_type", message: "Invalid input" }],
      },
      kind: "rejected",
    },
  ] as const)(
    "is preserved with its proposal and the server's explanation, and blocks its dependents, after $name",
    async ({ status, error, kind }) => {
      const { store, service } = await openPreparedStore();
      await captureThreePlays(service);
      const proposal = await commandOf(store, "cmd-0001");
      const api = createApi([{ status, error }]);

      const outcome = await run(store, api);

      expect(outcome).toBe("stopped");
      expect(api.log).toStrictEqual(["POST cmd-0001"]);
      expect(await store.listConflicts(gameId)).toStrictEqual([
        { command: proposal, conflict: { kind, status, error } },
      ]);
      expect(await store.hasOpenConflict(gameId)).toBe(true);
      expect(await pendingIds(store)).toStrictEqual(["cmd-0002", "cmd-0003"]);
    },
  );

  it("keeps the server's current play revision when a correction is stale", async () => {
    const { store, service } = await openPreparedStore();
    await service.savePlay(rushDraft(4));
    await service.correctPlay(`${gameId}-play-1`, rushDraft(9), "Wrong yardage");
    await service.savePlay(rushDraft(2));
    const correction = await commandOf(store, "cmd-0002");
    const error: ServerError = {
      code: "stale_revision",
      message: "The play has a newer revision than the expected one.",
      current: copyOf(serverPlay),
    };
    const api = createApi([
      { status: 201, revision: 2 },
      { status: 409, error },
    ]);

    const outcome = await run(store, api);

    expect(outcome).toBe("stopped");
    expect(api.log).toStrictEqual(["POST cmd-0001", "PUT cmd-0002"]);
    expect(await store.listConflicts(gameId)).toStrictEqual([
      { command: correction, conflict: { kind: "conflict", status: 409, error } },
    ]);
    expect(await pendingIds(store)).toStrictEqual(["cmd-0003"]);
  });

  it("is not sent again, and neither are its dependents, by a later run or after a reload", async () => {
    const { store, databaseName, service } = await openPreparedStore();
    await captureThreePlays(service);
    await run(store, createApi([{ status: 409, error: staleGameRevision }]));
    const conflictsBefore = await store.listConflicts(gameId);

    const again = createApi([]);
    const outcome = await run(store, again);
    const reloaded = await reopen(store, databaseName);
    const afterReload = createApi([]);
    await run(reloaded, afterReload);

    expect(outcome).toBe("stopped");
    expect(again.log).toStrictEqual([]);
    expect(afterReload.log).toStrictEqual([]);
    expect(await reloaded.listConflicts(gameId)).toStrictEqual(conflictsBefore);
    expect(await reloaded.hasOpenConflict(gameId)).toBe(true);
    expect(await pendingIds(reloaded)).toStrictEqual(["cmd-0002", "cmd-0003"]);
  });

  it.each([
    { status: 503, name: "an unavailable server" },
    { status: 500, name: "a server error" },
    { status: 429, name: "a rate limit" },
    { status: 408, name: "a request timeout" },
  ])(
    "is not a conflict after $name: the command stays pending and is sent again unchanged",
    async ({ status }) => {
      const { store, service } = await openPreparedStore();
      await captureThreePlays(service);
      const first = createApi([
        { status, error: { code: "unavailable", message: "Try again later." } },
      ]);

      const outcome = await run(store, first);
      const retry = createApi([
        { status: 201, revision: 2 },
        { status: 201, revision: 3 },
        { status: 201, revision: 4 },
      ]);
      await run(store, retry);

      expect(outcome).toBe("stopped");
      expect(await store.listConflicts(gameId)).toStrictEqual([]);
      expect(retry.bodies[0]).toBe(first.bodies[0]);
      expect(await pendingIds(store)).toStrictEqual([]);
    },
  );

  describe("found before it is sent", () => {
    it("is recorded as a conflict with the server's current play, and blocks its dependents", async () => {
      const databaseName = `conflicts-test-${++databaseCount}`;
      databaseNames.push(databaseName);
      const store = await openStoreNamed(databaseName);
      await store.prepareGame(gamePackage);
      const service = await store.openCaptureService(gameId);
      await service?.savePlay(rushDraft(4));
      await service?.correctPlay(`${gameId}-play-1`, rushDraft(9), "Wrong yardage");
      await service?.savePlay(rushDraft(2));
      const correction = await commandOf(store, "cmd-0002");
      const ownPlay = (await commandOf(store, "cmd-0001")).payload.play;
      const correctedElsewhere: PlayRevision = {
        ...ownPlay,
        revision: 2,
        observation: {
          family: "rush",
          outcome: "rush",
          period: 1,
          segments: [
            { kind: "rush", ballCarrier: { kind: "identified", playerId: "home-22" }, yards: 5 },
          ],
        },
      };
      const snapshot = copyOf({
        gameId,
        gameRevision: 3,
        cursor: "opaque-cursor-3",
        plays: [correctedElsewhere],
        projection: calculateGame(
          { setup: referenceGameSetup, plays: [correctedElsewhere] },
          PROTOTYPE_RULESET,
        ),
      });
      const log: string[] = [];
      const fetchFake = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        if (init?.method === "POST" || init?.method === "PUT") {
          log.push(`${init.method} ${new Headers(init.headers).get("idempotency-key")}`);
          return new Response("{}", { status: 201, headers: { "x-game-revision": "2" } });
        }
        log.push("GET snapshot");
        return new Response(JSON.stringify(snapshot), { status: 200 });
      };

      const outcome = await run(store, { fetch: fetchFake });

      expect(outcome).toBe("stopped");
      expect(log).toStrictEqual(["GET snapshot", "POST cmd-0001"]);
      expect(await store.listConflicts(gameId)).toStrictEqual([
        {
          command: correction,
          conflict: {
            kind: "conflict",
            error: {
              code: "stale_revision",
              message: expect.stringMatching(/.+/),
              current: correctedElsewhere,
            },
          },
        },
      ]);
      expect(await pendingIds(store)).toStrictEqual(["cmd-0003"]);
    });
  });
});
