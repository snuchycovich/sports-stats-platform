import "fake-indexeddb/auto";
import type { CaptureCommand, GamePackage } from "@stats/contracts";
import { PROTOTYPE_RULESET, calculateGame } from "@stats/domain";
import type { PlayDraft, PlayRevision } from "@stats/domain";
import {
  referenceGameAfterCorrection,
  referenceGameBeforeCorrection,
  referenceGameSetup,
} from "@stats/test-fixtures";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import { openCaptureStore } from "../dexie-capture-service";
import type { CaptureStore } from "../dexie-capture-service";
import { syncServerState } from "./sync-server-state";

const gameId = referenceGameSetup.gameId;
const gamePackage: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const rushDraft = (yards: number): PlayDraft => ({
  family: "rush",
  period: 1,
  ballCarrier: { kind: "identified", playerId: "home-22" },
  yards,
});

const serverPlay = referenceGameBeforeCorrection[0];
if (serverPlay === undefined) {
  throw new Error("The fixture has no plays");
}

/** A snapshot of the game as the API sends it: another device wrote its first play. */
const snapshot = copyOf({
  gameId,
  gameRevision: 3,
  cursor: "opaque-cursor-3",
  plays: [serverPlay],
  projection: calculateGame({ setup: referenceGameSetup, plays: [serverPlay] }, PROTOTYPE_RULESET),
});

let databaseCount = 0;
const openStores: CaptureStore[] = [];
const databaseNames: string[] = [];

const newDatabaseName = (): string => {
  const name = `server-state-test-${++databaseCount}`;
  databaseNames.push(name);
  return name;
};

const openStore = async (databaseName: string): Promise<CaptureStore> => {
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

/** A prepared game with two plays captured locally and not yet sent. */
const openStoreWithPendingPlays = async (): Promise<CaptureStore> => {
  const store = await openStore(newDatabaseName());
  await store.prepareGame(gamePackage);
  const service = await store.openCaptureService(gameId);
  await service?.savePlay(rushDraft(4));
  await service?.savePlay(rushDraft(7));
  return store;
};

/** A store with two pending local plays and the given server state already stored. */
const openStoreWithServerState = async (
  state: Parameters<CaptureStore["saveServerState"]>[0],
): Promise<CaptureStore> => {
  const store = await openStoreWithPendingPlays();
  await store.saveServerState(state);
  return store;
};

type Call = { readonly method: string; readonly url: string };

const serve = (respond: (url: string) => Response | Promise<Response>) => {
  const calls: Call[] = [];
  const fetchFake = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    calls.push({ method: init?.method ?? "GET", url: String(input) });
    return respond(String(input));
  };
  return { fetch: fetchFake, calls };
};

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

/** The server state row of a game, read straight from the local database. */
const serverStateRow = async (store: CaptureStore): Promise<unknown> =>
  store.database.table("serverState").get(gameId);

afterEach(async () => {
  for (const store of openStores.splice(0)) {
    store.close();
  }
  for (const name of databaseNames.splice(0)) {
    await Dexie.delete(name);
  }
});

describe("syncServerState", () => {
  describe("without a stored cursor", () => {
    it("requests the snapshot and stores the server plays, revision, and cursor", async () => {
      const store = await openStoreWithPendingPlays();
      const api = serve(() => json(snapshot));

      const outcome = await syncServerState({
        store,
        gameId,
        apiBaseUrl: "/api",
        fetch: api.fetch,
      });

      expect(outcome).toBe("complete");
      expect(api.calls).toStrictEqual([{ method: "GET", url: `/api/games/${gameId}/snapshot` }]);
      expect(await serverStateRow(store)).toStrictEqual({
        gameId,
        cursor: "opaque-cursor-3",
        gameRevision: 3,
        plays: [serverPlay],
      });
    });

    it("leaves the local revisions and the pending commands unchanged", async () => {
      const store = await openStoreWithPendingPlays();
      const revisionsBefore = await store.database.revisions.toArray();
      const pendingBefore = await store.listPendingEntries(gameId);
      const api = serve(() => json(snapshot));

      await syncServerState({ store, gameId, apiBaseUrl: "/api", fetch: api.fetch });

      expect(await store.database.revisions.toArray()).toStrictEqual(revisionsBefore);
      expect(await store.listPendingEntries(gameId)).toStrictEqual(pendingBefore);
      expect(pendingBefore).toHaveLength(2);
    });

    it("stores nothing when the snapshot breaks the contract", async () => {
      const store = await openStoreWithPendingPlays();
      const { cursor: _cursor, ...withoutCursor } = snapshot;
      const api = serve(() => json(withoutCursor));

      const outcome = await syncServerState({
        store,
        gameId,
        apiBaseUrl: "/api",
        fetch: api.fetch,
      });

      expect(outcome).toBe("stopped");
      expect(await serverStateRow(store)).toBeUndefined();
    });

    it("stores nothing when a snapshot includes a play from another game", async () => {
      const store = await openStoreWithPendingPlays();
      const api = serve(() =>
        json({ ...snapshot, plays: [...snapshot.plays, { ...serverPlay, gameId: "other-game" }] }),
      );

      expect(await syncServerState({ store, gameId, apiBaseUrl: "/api", fetch: api.fetch })).toBe(
        "stopped",
      );
      expect(await serverStateRow(store)).toBeUndefined();
    });

    it("stores nothing and stops when the network fails", async () => {
      const store = await openStoreWithPendingPlays();
      const api = serve(() => {
        throw new TypeError("Failed to fetch");
      });

      const outcome = await syncServerState({
        store,
        gameId,
        apiBaseUrl: "/api",
        fetch: api.fetch,
      });

      expect(outcome).toBe("stopped");
      expect(await serverStateRow(store)).toBeUndefined();
    });
  });

  it("starts an existing local database, from before server state was stored, with a snapshot", async () => {
    const databaseName = newDatabaseName();
    const legacy = new Dexie(databaseName);
    legacy.version(1).stores({
      games: "gameId",
      revisions: "[playId+revision], gameId",
      outbox: "commandId, gameId",
    });
    const localPlay: PlayRevision = { ...serverPlay, playId: `${gameId}-play-1` };
    const command: CaptureCommand = {
      commandId: "cmd-0001",
      schemaVersion: 1,
      commandType: "save_play",
      target: { gameId, playId: localPlay.playId },
      diagnostics: { deviceId: "tablet-01", localSequence: 1 },
      clientTimestamp: "2026-12-03T18:30:00.000Z",
      expectedGameRevision: 1,
      payload: { play: localPlay },
    };
    await legacy.table("games").put({ gameId, gamePackage });
    await legacy
      .table("revisions")
      .add({ gameId, playId: localPlay.playId, revision: 1, play: localPlay });
    await legacy.table("outbox").add({ commandId: "cmd-0001", gameId, localSequence: 1, command });
    legacy.close();

    const store = await openStore(databaseName);
    const api = serve(() => json(snapshot));
    const stateBefore = await serverStateRow(store);
    await syncServerState({ store, gameId, apiBaseUrl: "/api", fetch: api.fetch });

    expect(stateBefore).toBeUndefined();
    expect(await store.listPendingCommands(gameId)).toStrictEqual([command]);
    expect(await store.database.revisions.count()).toBe(1);
    expect(api.calls).toHaveLength(1);
    expect(await serverStateRow(store)).toMatchObject({ cursor: "opaque-cursor-3" });
  });

  describe("with a stored cursor", () => {
    const firstFive = referenceGameBeforeCorrection.slice(0, 5);
    const newPlay = referenceGameBeforeCorrection[5];
    const correctedPlay = referenceGameAfterCorrection[5];
    if (newPlay === undefined || correctedPlay === undefined) {
      throw new Error("The fixture has no sixth play");
    }
    const storedState = { gameId, cursor: "opaque-cursor-3", gameRevision: 3, plays: firstFive };

    /** Another device wrote a sixth play at game revision 4 and corrected it at revision 5. */
    const changes = copyOf({
      changes: [
        { cursor: "opaque-cursor-4", gameRevision: 4, play: newPlay },
        { cursor: "opaque-cursor-5", gameRevision: 5, play: correctedPlay },
      ],
      nextCursor: "opaque-cursor-5",
      gameRevision: 5,
      projection: { versions: snapshot.projection.versions },
    });

    it("requests the changes after the cursor and stores the plays, revision, and next cursor", async () => {
      const store = await openStoreWithServerState(storedState);
      const api = serve(() => json(changes));

      const outcome = await syncServerState({
        store,
        gameId,
        apiBaseUrl: "/api",
        fetch: api.fetch,
      });

      expect(outcome).toBe("complete");
      expect(api.calls).toStrictEqual([
        {
          method: "GET",
          url: `/api/games/${gameId}/changes?after=${encodeURIComponent("opaque-cursor-3")}`,
        },
      ]);
      expect(await serverStateRow(store)).toStrictEqual({
        gameId,
        cursor: "opaque-cursor-5",
        gameRevision: 5,
        plays: copyOf(referenceGameAfterCorrection),
      });
    });

    it("applies the changes in game revision order, whatever order they arrive in", async () => {
      const store = await openStoreWithServerState(storedState);
      const reversed = { ...changes, changes: [...changes.changes].reverse() };
      const api = serve(() => json(reversed));

      await syncServerState({ store, gameId, apiBaseUrl: "/api", fetch: api.fetch });

      expect(await serverStateRow(store)).toStrictEqual({
        gameId,
        cursor: "opaque-cursor-5",
        gameRevision: 5,
        plays: copyOf(referenceGameAfterCorrection),
      });
    });

    it("leaves the local revisions and the pending commands unchanged", async () => {
      const store = await openStoreWithServerState(storedState);
      const revisionsBefore = await store.database.revisions.toArray();
      const pendingBefore = await store.listPendingEntries(gameId);
      const api = serve(() => json(changes));

      await syncServerState({ store, gameId, apiBaseUrl: "/api", fetch: api.fetch });

      expect(await store.database.revisions.toArray()).toStrictEqual(revisionsBefore);
      expect(await store.listPendingEntries(gameId)).toStrictEqual(pendingBefore);
    });

    it("keeps the previous state and cursor when the changes break the contract", async () => {
      const store = await openStoreWithServerState(storedState);
      const { nextCursor: _nextCursor, ...withoutNextCursor } = changes;
      const api = serve(() => json(withoutNextCursor));

      const outcome = await syncServerState({
        store,
        gameId,
        apiBaseUrl: "/api",
        fetch: api.fetch,
      });

      expect(outcome).toBe("stopped");
      expect(await serverStateRow(store)).toStrictEqual(copyOf(storedState));
    });

    it.each([
      {
        name: "the first revision is missing",
        body: { ...changes, changes: changes.changes.slice(1) },
      },
      {
        name: "the last revision is missing",
        body: { ...changes, changes: changes.changes.slice(0, 1) },
      },
      { name: "an empty response reports a newer revision", body: { ...changes, changes: [] } },
      {
        name: "a change belongs to another game",
        body: {
          ...changes,
          changes: changes.changes.map((change) =>
            change.gameRevision === 5
              ? { ...change, play: { ...change.play, gameId: "other-game" } }
              : change,
          ),
        },
      },
    ])("keeps the previous state and cursor when $name", async ({ body }) => {
      const store = await openStoreWithServerState(storedState);
      const api = serve(() => json(body));

      expect(await syncServerState({ store, gameId, apiBaseUrl: "/api", fetch: api.fetch })).toBe(
        "stopped",
      );
      expect(await serverStateRow(store)).toStrictEqual(copyOf(storedState));
    });

    it("keeps the previous state and cursor, and reports the error, when storing the result fails", async () => {
      const store = await openStoreWithServerState(storedState);
      store.database.serverState.hook("updating", () => {
        throw new Error("The disk is full");
      });
      const api = serve(() => json(changes));

      await expect(
        syncServerState({ store, gameId, apiBaseUrl: "/api", fetch: api.fetch }),
      ).rejects.toThrow("The disk is full");

      expect(await serverStateRow(store)).toStrictEqual(copyOf(storedState));
    });
  });

  describe("with a cursor the server no longer serves", () => {
    const firstFive = referenceGameBeforeCorrection.slice(0, 5);
    const storedState = { gameId, cursor: "opaque-cursor-3", gameRevision: 3, plays: firstFive };
    const currentSnapshot = copyOf({
      gameId,
      gameRevision: 7,
      cursor: "opaque-cursor-7",
      plays: referenceGameAfterCorrection,
      projection: calculateGame(
        { setup: referenceGameSetup, plays: referenceGameAfterCorrection },
        PROTOTYPE_RULESET,
      ),
    });
    const expired = (): Response =>
      new Response(
        JSON.stringify({
          error: {
            code: "cursor_expired",
            message: "The cursor is outside the changes this server can serve.",
            snapshot: `/games/${gameId}/snapshot`,
            current: { gameRevision: 7 },
          },
        }),
        { status: 410, headers: { "content-type": "application/json" } },
      );
    const changesUrl = (cursor: string): string =>
      `/api/games/${gameId}/changes?after=${encodeURIComponent(cursor)}`;
    const snapshotUrl = `/api/games/${gameId}/snapshot`;

    /** The changes route answers 410 for the stored cursor, and the snapshot is served. */
    const respondExpired = (snapshotResponse: () => Response | Promise<Response>) =>
      serve((url) => (url.includes("/changes") ? expired() : snapshotResponse()));

    it("fetches the snapshot and replaces the server state with it, cursor included", async () => {
      const store = await openStoreWithServerState(storedState);
      const api = respondExpired(() => json(currentSnapshot));

      const outcome = await syncServerState({
        store,
        gameId,
        apiBaseUrl: "/api",
        fetch: api.fetch,
      });

      expect(outcome).toBe("complete");
      expect(api.calls).toStrictEqual([
        { method: "GET", url: changesUrl("opaque-cursor-3") },
        { method: "GET", url: snapshotUrl },
      ]);
      expect(await serverStateRow(store)).toStrictEqual({
        gameId,
        cursor: "opaque-cursor-7",
        gameRevision: 7,
        plays: copyOf(referenceGameAfterCorrection),
      });
    });

    it("resumes from the cursor of that snapshot", async () => {
      const store = await openStoreWithServerState(storedState);
      const recovery = respondExpired(() => json(currentSnapshot));
      await syncServerState({ store, gameId, apiBaseUrl: "/api", fetch: recovery.fetch });
      const resumed = serve(() =>
        json({
          changes: [],
          nextCursor: "opaque-cursor-7",
          gameRevision: 7,
          projection: { versions: currentSnapshot.projection.versions },
        }),
      );

      const outcome = await syncServerState({
        store,
        gameId,
        apiBaseUrl: "/api",
        fetch: resumed.fetch,
      });

      expect(outcome).toBe("complete");
      expect(resumed.calls).toStrictEqual([{ method: "GET", url: changesUrl("opaque-cursor-7") }]);
    });

    it("keeps the local revisions and the pending commands", async () => {
      const store = await openStoreWithServerState(storedState);
      const revisionsBefore = await store.database.revisions.toArray();
      const pendingBefore = await store.listPendingEntries(gameId);
      const api = respondExpired(() => json(currentSnapshot));

      await syncServerState({ store, gameId, apiBaseUrl: "/api", fetch: api.fetch });

      expect(await store.database.revisions.toArray()).toStrictEqual(revisionsBefore);
      expect(await store.listPendingEntries(gameId)).toStrictEqual(pendingBefore);
      expect(pendingBefore).toHaveLength(2);
    });

    it.each([
      {
        name: "the snapshot request fails",
        snapshotResponse: (): Response => {
          throw new TypeError("Failed to fetch");
        },
      },
      {
        name: "the snapshot is refused",
        snapshotResponse: (): Response => new Response("{}", { status: 503 }),
      },
      {
        name: "the snapshot breaks the contract",
        snapshotResponse: (): Response => json({ ...currentSnapshot, cursor: "" }),
      },
    ])("keeps the previous state and cursor when $name", async ({ snapshotResponse }) => {
      const store = await openStoreWithServerState(storedState);
      const api = respondExpired(snapshotResponse);

      const outcome = await syncServerState({
        store,
        gameId,
        apiBaseUrl: "/api",
        fetch: api.fetch,
      });

      expect(outcome).toBe("stopped");
      expect(await serverStateRow(store)).toStrictEqual(copyOf(storedState));
    });

    it("does not fetch the snapshot for a failure that is not an expired cursor", async () => {
      const store = await openStoreWithServerState(storedState);
      const api = serve(() => new Response("{}", { status: 503 }));

      const outcome = await syncServerState({
        store,
        gameId,
        apiBaseUrl: "/api",
        fetch: api.fetch,
      });

      expect(outcome).toBe("stopped");
      expect(api.calls).toStrictEqual([{ method: "GET", url: changesUrl("opaque-cursor-3") }]);
    });
  });
});
