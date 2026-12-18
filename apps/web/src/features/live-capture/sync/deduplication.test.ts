import "fake-indexeddb/auto";
import type { GamePackage } from "@stats/contracts";
import { ENGINE_VERSION, PROTOTYPE_VERSIONS } from "@stats/domain";
import type { PlayDraft, PlayRevision } from "@stats/domain";
import { referenceGameBeforeCorrection, referenceGameSetup } from "@stats/test-fixtures";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import type { CaptureService } from "../capture-service";
import { openCaptureStore } from "../dexie-capture-service";
import type { CaptureStore } from "../dexie-capture-service";
import { syncOutbox } from "./send-pending-commands";
import { syncServerState } from "./sync-server-state";

const gameId = referenceGameSetup.gameId;
const gamePackage: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };
const localPlayId = (sequence: number): string => `${gameId}-play-${sequence}`;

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
  const databaseName = `deduplication-test-${++databaseCount}`;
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
  await store.saveServerState({ gameId, cursor: "opaque-cursor-1", gameRevision: 1, plays: [] });
  return store;
};

const serviceOf = async (store: CaptureStore): Promise<CaptureService> => {
  const service = await store.openCaptureService(gameId);
  if (service === undefined) {
    throw new Error("Expected the prepared game to be available");
  }
  return service;
};

/** The server acknowledges every create or correction at the next revision. */
const acknowledgingFetch = (firstRevision: number): typeof fetch => {
  let revision = firstRevision;
  return async () =>
    new Response("{}", {
      status: 201,
      headers: { "content-type": "application/json", "x-game-revision": String(revision++) },
    });
};

const sendPending = (store: CaptureStore) =>
  syncOutbox({ store, gameId, apiBaseUrl: "/api", fetch: acknowledgingFetch(2) });

const changesFetch = (
  changes: readonly { readonly gameRevision: number; readonly play: PlayRevision }[],
  gameRevision: number,
): typeof fetch => {
  const body = copyOf({
    changes: changes.map((change) => ({
      cursor: `opaque-cursor-${change.gameRevision}`,
      ...change,
    })),
    nextCursor: `opaque-cursor-${gameRevision}`,
    gameRevision,
    projection: { versions: { ...PROTOTYPE_VERSIONS, engine: ENGINE_VERSION } },
  });
  return async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
};

const applyChanges = (store: CaptureStore, fetchChanges: typeof fetch) =>
  syncServerState({ store, gameId, apiBaseUrl: "/api", fetch: fetchChanges });

const idsOf = async (service: CaptureService): Promise<readonly string[]> =>
  (await service.listPlays()).map(({ playId }) => playId);

/** The first local play, already acknowledged, as the server now reports it back. */
const syncedOwnPlay = async (store: CaptureStore): Promise<PlayRevision> => {
  const [own] = await (await serviceOf(store)).listPlays();
  if (own === undefined) {
    throw new Error("Expected the first local play");
  }
  return own;
};

describe("a server change for a play that is already reflected locally", () => {
  it("shows the play once, with the server's other plays, and leaves the unsent local work intact", async () => {
    const store = await openStore();
    const first = await serviceOf(store);
    await first.savePlay(rushDraft(4));
    await sendPending(store);
    await first.savePlay(rushDraft(7));
    const ownPlay = await syncedOwnPlay(store);
    const revisionsBefore = await store.database.revisions.toArray();
    const pendingBefore = await store.listPendingEntries(gameId);

    const outcome = await applyChanges(
      store,
      changesFetch(
        [
          { gameRevision: 2, play: ownPlay },
          { gameRevision: 3, play: otherDevicePlay },
        ],
        3,
      ),
    );
    const reopened = await serviceOf(store);

    expect(outcome).toBe("complete");
    expect(await idsOf(reopened)).toStrictEqual([
      localPlayId(1),
      localPlayId(2),
      otherDevicePlay.playId,
    ]);
    expect(await reopened.listRevisions(ownPlay.playId)).toHaveLength(1);
    expect(await store.database.revisions.toArray()).toStrictEqual(revisionsBefore);
    expect(pendingBefore.map(({ command }) => command.commandId)).toStrictEqual(["cmd-0002"]);
    expect(await store.listPendingEntries(gameId)).toStrictEqual(pendingBefore);
  });

  it("still shows the play once when the same change is applied again", async () => {
    const store = await openStore();
    await (await serviceOf(store)).savePlay(rushDraft(4));
    await sendPending(store);
    const ownPlay = await syncedOwnPlay(store);
    const changes = changesFetch([{ gameRevision: 2, play: ownPlay }], 2);

    await applyChanges(store, changes);
    await applyChanges(store, changes);

    const reopened = await serviceOf(store);
    expect(await idsOf(reopened)).toStrictEqual([localPlayId(1)]);
    expect(await reopened.listRevisions(ownPlay.playId)).toHaveLength(1);
  });

  it("keeps the local revision of a play that was corrected and not yet sent", async () => {
    const store = await openStore();
    const first = await serviceOf(store);
    await first.savePlay(rushDraft(4));
    await sendPending(store);
    const ownPlay = await syncedOwnPlay(store);
    await first.correctPlay(localPlayId(1), rushDraft(9), "Wrong yardage");

    await applyChanges(store, changesFetch([{ gameRevision: 2, play: ownPlay }], 2));

    const reopened = await serviceOf(store);
    const [current] = await reopened.listPlays();
    expect(await idsOf(reopened)).toStrictEqual([localPlayId(1)]);
    expect(current?.revision).toBe(2);
    expect(
      (await reopened.listRevisions(localPlayId(1))).map(({ revision }) => revision),
    ).toStrictEqual([1, 2]);
  });
});
