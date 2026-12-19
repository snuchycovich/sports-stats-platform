import "fake-indexeddb/auto";
import type { GamePackage } from "@stats/contracts";
import { ENGINE_VERSION, PROTOTYPE_VERSIONS } from "@stats/domain";
import type { PlayDraft, PlayRevision } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import type { CaptureService } from "../capture-service";
import { openCaptureStore } from "../dexie-capture-service";
import type { CaptureStore } from "../dexie-capture-service";
import { syncServerState } from "./sync-server-state";

const gameId = referenceGameSetup.gameId;
const gamePackage: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };
const playId = `${gameId}-play-1`;

const rushDraft = (yards: number): PlayDraft => ({
  family: "rush",
  period: 1,
  ballCarrier: { kind: "identified", playerId: "home-22" },
  yards,
});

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

/** A device with one play of its own, already known to the server at revision 1. */
const openStoreWithOwnPlay = async (): Promise<{
  readonly store: CaptureStore;
  readonly service: CaptureService;
  readonly own: PlayRevision;
}> => {
  const databaseName = `play-view-test-${++databaseCount}`;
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
  const service = await store.openCaptureService(gameId);
  if (service === undefined) {
    throw new Error("Expected the prepared game to be available");
  }
  await service.savePlay(rushDraft(4));
  const [own] = await service.listPlays();
  if (own === undefined) {
    throw new Error("Expected the first play");
  }
  return { store, service, own };
};

/** Another device revised the play: the server now holds its revision 2. */
const downloadRevisionTwo = (store: CaptureStore, own: PlayRevision) => {
  const revised: PlayRevision = {
    ...own,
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
  const changes = {
    changes: [
      { cursor: "opaque-cursor-2", gameRevision: 2, play: own },
      { cursor: "opaque-cursor-3", gameRevision: 3, play: revised },
    ],
    nextCursor: "opaque-cursor-3",
    gameRevision: 3,
    projection: { versions: { ...PROTOTYPE_VERSIONS, engine: ENGINE_VERSION } },
  };
  return syncServerState({
    store,
    gameId,
    apiBaseUrl: "/api",
    fetch: async () => new Response(JSON.stringify(changes), { status: 200 }),
  });
};

describe("what the capture service shows", () => {
  it("includes the plays that a sync downloaded, without reopening", async () => {
    const { store, service, own } = await openStoreWithOwnPlay();

    await downloadRevisionTwo(store, own);

    const [shown] = await service.listPlays();
    expect(shown?.revision).toBe(2);
    expect((await service.listRevisions(playId)).map(({ revision }) => revision)).toStrictEqual([
      1, 2,
    ]);
    expect((await service.getProjection()).plays.map(({ playId: id }) => id)).toStrictEqual([
      playId,
    ]);
  });
});

describe("a correction of a play that changed since the operator last saw it", () => {
  it("is refused, and writes nothing", async () => {
    const { store, service, own } = await openStoreWithOwnPlay();
    const revisionsBefore = await store.database.revisions.toArray();
    const commandsBefore = await store.listPendingCommands(gameId);
    await downloadRevisionTwo(store, own);

    const result = await service.correctPlay(playId, rushDraft(9), "Wrong yardage");

    expect(result).toStrictEqual({ ok: false, code: "play_changed" });
    expect(await store.database.revisions.toArray()).toStrictEqual(revisionsBefore);
    expect(await store.listPendingCommands(gameId)).toStrictEqual(commandsBefore);
  });

  it("is built on the revision that the operator then saw", async () => {
    const { store, service, own } = await openStoreWithOwnPlay();
    await downloadRevisionTwo(store, own);
    await service.listPlays();

    const result = await service.correctPlay(playId, rushDraft(9), "Wrong yardage");

    expect(result).toStrictEqual({ ok: true });
    const correction = (await store.listPendingCommands(gameId)).find(
      ({ commandType }) => commandType === "correct_play",
    );
    expect(correction?.commandType === "correct_play" && correction.expectedPlayRevision).toBe(2);
    expect(correction?.payload.play.revision).toBe(3);
  });

  it("is accepted as before when the play did not change", async () => {
    const { store, service } = await openStoreWithOwnPlay();

    const result = await service.correctPlay(playId, rushDraft(9), "Wrong yardage");

    expect(result).toStrictEqual({ ok: true });
    expect(
      (await store.listPendingCommands(gameId)).map(({ commandType }) => commandType),
    ).toStrictEqual(["save_play", "correct_play"]);
  });
});
