import "fake-indexeddb/auto";
import type { GamePackage } from "@stats/contracts";
import {
  ENGINE_VERSION,
  PROTOTYPE_RULESET,
  PROTOTYPE_VERSIONS,
  calculateGame,
} from "@stats/domain";
import type { PlayDraft, PlayRevision } from "@stats/domain";
import { referenceGameBeforeCorrection, referenceGameSetup } from "@stats/test-fixtures";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import type { CaptureService } from "../capture-service";
import { openCaptureStore } from "../dexie-capture-service";
import type { CaptureStore } from "../dexie-capture-service";
import { syncOutbox } from "./send-pending-commands";
import { startSyncController } from "./sync-controller";
import type { RunOutcome } from "./sync-controller";

const gameId = referenceGameSetup.gameId;
const gamePackage: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const rushDraft = (yards: number): PlayDraft => ({
  family: "rush",
  period: 1,
  ballCarrier: { kind: "identified", playerId: "home-22" },
  yards,
});

/** A play that another device wrote. */
const otherDevicePlay = referenceGameBeforeCorrection[0];
if (otherDevicePlay === undefined) {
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

const openStore = async (): Promise<CaptureStore> => {
  const databaseName = `sync-run-test-${++databaseCount}`;
  databaseNames.push(databaseName);
  let commands = 0;
  const store = await openCaptureStore({
    databaseName,
    deviceId: "tablet-01",
    newCommandId: () => `cmd-${String(++commands).padStart(4, "0")}`,
    now: () => "2026-12-03T18:30:00.000Z",
  });
  openStores.push(store);
  await store.prepareGame(gamePackage);
  return store;
};

const serviceOf = async (store: CaptureStore): Promise<CaptureService> => {
  const service = await store.openCaptureService(gameId);
  if (service === undefined) {
    throw new Error("Expected the prepared game to be available");
  }
  return service;
};

const captureThreePlays = async (store: CaptureStore): Promise<void> => {
  const service = await serviceOf(store);
  await service.savePlay(rushDraft(4));
  await service.savePlay(rushDraft(7));
  await service.savePlay(rushDraft(2));
};

/** A new play, its correction, and a third play: the correction depends on the first play. */
const captureCorrectionBetweenPlays = async (store: CaptureStore): Promise<void> => {
  const service = await serviceOf(store);
  await service.savePlay(rushDraft(4));
  await service.correctPlay(`${gameId}-play-1`, rushDraft(9), "Wrong yardage");
  await service.savePlay(rushDraft(2));
};

/** Server state stored at revision 1, as an earlier sync left it. */
const storeServerStateAtRevisionOne = (store: CaptureStore): Promise<void> =>
  store.saveServerState({ gameId, cursor: "opaque-cursor-1", gameRevision: 1, plays: [] });

const versions = { ...PROTOTYPE_VERSIONS, engine: ENGINE_VERSION };

const snapshotOf = (plays: readonly PlayRevision[], gameRevision: number) =>
  copyOf({
    gameId,
    gameRevision,
    cursor: `opaque-cursor-${gameRevision}`,
    plays,
    projection: calculateGame({ setup: referenceGameSetup, plays }, PROTOTYPE_RULESET),
  });

const changesOf = (
  changes: readonly { readonly gameRevision: number; readonly play: PlayRevision }[],
  gameRevision: number,
) =>
  copyOf({
    changes: changes.map((change) => ({
      cursor: `opaque-cursor-${change.gameRevision}`,
      ...change,
    })),
    nextCursor: `opaque-cursor-${gameRevision}`,
    gameRevision,
    projection: { versions },
  });

const playOfCommand = async (store: CaptureStore, commandId: string): Promise<PlayRevision> => {
  const row = (await store.database.outbox.get(commandId)) as
    | { readonly command: { readonly payload: { readonly play: PlayRevision } } }
    | undefined;
  if (row === undefined) {
    throw new Error(`Expected the command ${commandId}`);
  }
  return row.command.payload.play;
};

const storedRequestOf = async (store: CaptureStore, commandId: string): Promise<unknown> =>
  ((await store.database.outbox.get(commandId)) as { readonly request?: unknown }).request;

const pendingIds = async (store: CaptureStore): Promise<readonly string[]> =>
  (await store.listPendingCommands(gameId)).map(({ commandId }) => commandId);

type ApiOptions = {
  /** The game revision each create is acknowledged at, in order. */
  readonly acknowledged: readonly number[];
  readonly snapshot?: unknown;
  /** The answer of the changes route; it may wait or fail. */
  readonly changes?: () => Response | Promise<Response>;
};

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

/** A fake API that logs every request as `POST <command ID>`, `GET snapshot`, or `GET changes`. */
const createApi = ({ acknowledged, snapshot, changes }: ApiOptions) => {
  let creates = 0;
  const log: string[] = [];
  const fetchFake = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (init?.method === "POST" || init?.method === "PUT") {
      log.push(`${init.method} ${new Headers(init.headers).get("idempotency-key")}`);
      return new Response("{}", {
        status: 201,
        headers: {
          "content-type": "application/json",
          "x-game-revision": String(acknowledged[creates++]),
        },
      });
    }
    if (url.includes("/snapshot")) {
      log.push("GET snapshot");
      return json(snapshot);
    }
    log.push("GET changes");
    return changes === undefined ? new Response("{}", { status: 404 }) : changes();
  };
  return { fetch: fetchFake, log };
};

const run = (store: CaptureStore, api: { readonly fetch: typeof fetch }): Promise<RunOutcome> =>
  syncOutbox({ store, gameId, apiBaseUrl: "/api", fetch: api.fetch });

describe("a sync run without server state", () => {
  it("fetches and applies the snapshot before it sends the pending commands, and keeps the local work", async () => {
    const store = await openStore();
    await captureThreePlays(store);
    const revisionsBefore = await store.database.revisions.toArray();
    const snapshot = snapshotOf([otherDevicePlay], 1);
    const api = createApi({ acknowledged: [2, 3, 4], snapshot });

    const outcome = await run(store, api);

    expect(outcome).toBe("complete");
    expect(api.log).toStrictEqual([
      "GET snapshot",
      "POST cmd-0001",
      "POST cmd-0002",
      "POST cmd-0003",
    ]);
    expect(await store.getServerState(gameId)).toStrictEqual({
      gameId,
      cursor: "opaque-cursor-1",
      gameRevision: 1,
      plays: [otherDevicePlay],
    });
    expect(await store.database.revisions.toArray()).toStrictEqual(revisionsBefore);
    expect(await pendingIds(store)).toStrictEqual([]);
  });

  it("stops before the commands that the snapshot conflicts with, and keeps them pending", async () => {
    const store = await openStore();
    await captureCorrectionBetweenPlays(store);
    const ownPlay = await playOfCommand(store, "cmd-0001");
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
    const pendingBefore = await store.listPendingEntries(gameId);
    const api = createApi({
      acknowledged: [2, 3, 4],
      snapshot: snapshotOf([correctedElsewhere], 3),
    });

    const outcome = await run(store, api);

    expect(outcome).toBe("stopped");
    expect(api.log).not.toContain("PUT cmd-0002");
    expect(api.log).not.toContain("POST cmd-0003");
    const proposal = pendingBefore.find(({ command }) => command.commandId === "cmd-0002")?.command;
    expect(await store.listConflicts(gameId)).toStrictEqual([
      {
        command: proposal,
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
    expect(await store.listPendingEntries(gameId)).toStrictEqual(
      pendingBefore.filter(({ command }) => command.commandId === "cmd-0003"),
    );
  });
});

describe("a revision gap during a sync run", () => {
  const openStoreWithThreePlays = async (): Promise<CaptureStore> => {
    const store = await openStore();
    await captureThreePlays(store);
    await storeServerStateAtRevisionOne(store);
    return store;
  };

  it("recovers the missing changes and resumes the dependents in the same run, sending the acknowledged command once", async () => {
    const store = await openStoreWithThreePlays();
    const ownPlay = await playOfCommand(store, "cmd-0001");
    const changes = changesOf(
      [
        { gameRevision: 2, play: otherDevicePlay },
        { gameRevision: 3, play: ownPlay },
      ],
      3,
    );
    const api = createApi({ acknowledged: [3, 4, 5], changes: () => json(changes) });

    const outcome = await run(store, api);

    expect(outcome).toBe("complete");
    expect(api.log).toStrictEqual([
      "POST cmd-0001",
      "GET changes",
      "POST cmd-0002",
      "POST cmd-0003",
    ]);
    expect(await store.hasOpenGap(gameId)).toBe(false);
    expect(await pendingIds(store)).toStrictEqual([]);
    expect(await storedRequestOf(store, "cmd-0001")).toMatchObject({
      method: "POST",
      headers: { "idempotency-key": "cmd-0001", "x-expected-game-revision": "1" },
    });
  });

  it.each([
    {
      name: "the recovery request fails",
      changes: (): Response => {
        throw new TypeError("Failed to fetch");
      },
    },
    {
      name: "the applied state is still behind the acknowledged revision",
      changes: (): Response => json(changesOf([{ gameRevision: 2, play: otherDevicePlay }], 2)),
    },
  ])("keeps the gap and sends no dependent when $name", async ({ changes }) => {
    const store = await openStoreWithThreePlays();
    const api = createApi({ acknowledged: [3, 4, 5], changes });

    const outcome = await run(store, api);

    expect(outcome).toBe("stopped");
    expect(api.log).toStrictEqual(["POST cmd-0001", "GET changes"]);
    expect(await store.hasOpenGap(gameId)).toBe(true);
    expect(await pendingIds(store)).toStrictEqual(["cmd-0002", "cmd-0003"]);
  });
});

describe("a sync run that reconnects with a cursor and nothing to send", () => {
  const caughtUp = changesOf([{ gameRevision: 2, play: otherDevicePlay }], 2);

  const openStoreWithCursor = async (): Promise<CaptureStore> => {
    const store = await openStore();
    await storeServerStateAtRevisionOne(store);
    return store;
  };

  it("reads the changes after the cursor and applies them", async () => {
    const store = await openStoreWithCursor();
    const api = createApi({ acknowledged: [], changes: () => json(caughtUp) });

    const outcome = await run(store, api);

    expect(outcome).toBe("complete");
    expect(api.log).toStrictEqual(["GET changes"]);
    expect(await store.getServerState(gameId)).toStrictEqual({
      gameId,
      cursor: "opaque-cursor-2",
      gameRevision: 2,
      plays: [otherDevicePlay],
    });
  });

  it("keeps the same state and cursor when the client is already up to date", async () => {
    const store = await openStoreWithCursor();
    const upToDate = { ...changesOf([], 1), nextCursor: "opaque-cursor-1" };
    const api = createApi({ acknowledged: [], changes: () => json(upToDate) });
    const before = await store.getServerState(gameId);

    const outcome = await run(store, api);

    expect(outcome).toBe("complete");
    expect(api.log).toStrictEqual(["GET changes"]);
    expect(await store.getServerState(gameId)).toStrictEqual(before);
  });

  it("stops and keeps the state when the request fails", async () => {
    const store = await openStoreWithCursor();
    const api = createApi({
      acknowledged: [],
      changes: () => {
        throw new TypeError("Failed to fetch");
      },
    });
    const before = await store.getServerState(gameId);

    const outcome = await run(store, api);

    expect(outcome).toBe("stopped");
    expect(await store.getServerState(gameId)).toStrictEqual(before);
  });

  it("does not read changes when commands are pending and every upload is acknowledged in turn", async () => {
    const store = await openStoreWithCursor();
    await captureThreePlays(store);
    const api = createApi({ acknowledged: [2, 3, 4], changes: () => json(caughtUp) });

    const outcome = await run(store, api);

    expect(outcome).toBe("complete");
    expect(api.log).toStrictEqual(["POST cmd-0001", "POST cmd-0002", "POST cmd-0003"]);
  });

  it("is started by the browser coming back online", async () => {
    const store = await openStoreWithCursor();
    const api = createApi({ acknowledged: [], changes: () => json(caughtUp) });
    const events = {
      window: new EventTarget(),
      document: Object.assign(new EventTarget(), {
        visibilityState: "visible" as DocumentVisibilityState,
      }),
    };
    startSyncController({
      run: () => run(store, api),
      events,
      onError: (error: unknown) => {
        throw error;
      },
    });

    events.window.dispatchEvent(new Event("online"));
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(api.log).toStrictEqual(["GET changes"]);
    expect((await store.getServerState(gameId))?.cursor).toBe("opaque-cursor-2");
  });
});

describe("the controller around a sync run", () => {
  it("shares one active run between triggers while a gap is being recovered, and sends nothing twice", async () => {
    const store = await openStore();
    await captureThreePlays(store);
    await storeServerStateAtRevisionOne(store);
    const ownPlay = await playOfCommand(store, "cmd-0001");
    const changes = changesOf(
      [
        { gameRevision: 2, play: otherDevicePlay },
        { gameRevision: 3, play: ownPlay },
      ],
      3,
    );
    let changeRequests = 0;
    let release = (): void => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let recoveryStarted = (): void => {};
    const started = new Promise<void>((resolve) => {
      recoveryStarted = resolve;
    });
    const api = createApi({
      acknowledged: [3, 4, 5],
      changes: async () => {
        changeRequests += 1;
        if (changeRequests > 1) {
          return json({ ...changesOf([], 3), nextCursor: "opaque-cursor-3" });
        }
        recoveryStarted();
        await released;
        return json(changes);
      },
    });
    const counts = { started: 0, active: 0, mostActive: 0 };
    const events = {
      window: new EventTarget(),
      document: Object.assign(new EventTarget(), {
        visibilityState: "visible" as DocumentVisibilityState,
      }),
    };
    const controller = startSyncController({
      run: async () => {
        counts.started += 1;
        counts.active += 1;
        counts.mostActive = Math.max(counts.mostActive, counts.active);
        try {
          return await run(store, api);
        } finally {
          counts.active -= 1;
        }
      },
      events,
      onError: (error: unknown) => {
        throw error;
      },
    });

    events.window.dispatchEvent(new Event("online"));
    await started;
    events.window.dispatchEvent(new Event("online"));
    events.document.dispatchEvent(new Event("visibilitychange"));
    void controller.retry();
    release();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(api.log).toStrictEqual([
      "POST cmd-0001",
      "GET changes",
      "POST cmd-0002",
      "POST cmd-0003",
      "GET changes",
    ]);
    expect(counts.mostActive).toBe(1);
    expect(counts.started).toBe(2);
    expect(await pendingIds(store)).toStrictEqual([]);
  });
});
