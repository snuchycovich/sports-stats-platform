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
import { syncServerState } from "./sync-server-state";

const gameId = referenceGameSetup.gameId;
const gamePackage: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };
const playId = (sequence: number): string => `${gameId}-play-${sequence}`;

const rushDraft = (yards: number): PlayDraft => ({
  family: "rush",
  period: 1,
  ballCarrier: { kind: "identified", playerId: "home-22" },
  yards,
});

const template = referenceGameBeforeCorrection[0];
if (template === undefined) {
  throw new Error("The fixture has no plays");
}

/** A play of the server, named as the plays of this device are. */
const serverPlay = (sequence: number): PlayRevision => ({
  ...template,
  playId: playId(sequence),
  gameId,
  orderKey: String(sequence).padStart(16, "0"),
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

const openStoreWithServerPlays = async (
  sequences: readonly number[],
): Promise<{ readonly store: CaptureStore; readonly service: CaptureService }> => {
  const databaseName = `play-ids-test-${++databaseCount}`;
  databaseNames.push(databaseName);
  const store = await openCaptureStore({
    databaseName,
    deviceId: "tablet-01",
    newCommandId: () => `cmd-${databaseCount}-${Math.random()}`,
    now: () => "2026-12-03T18:30:00.000Z",
  });
  openStores.push(store);
  await store.prepareGame(gamePackage);
  await store.saveServerState({
    gameId,
    cursor: "opaque-cursor-3",
    gameRevision: 3,
    plays: sequences.map(serverPlay),
  });
  const service = await store.openCaptureService(gameId);
  if (service === undefined) {
    throw new Error("Expected the prepared game to be available");
  }
  return { store, service };
};

const idsOf = async (service: CaptureService): Promise<readonly string[]> =>
  (await service.listPlays()).map(({ playId: id }) => id);

describe("the ID of a play captured on this device", () => {
  it("is not the ID of a play that only the server holds", async () => {
    const { service } = await openStoreWithServerPlays([1, 2, 4]);

    await service.savePlay(rushDraft(4));

    const ids = await idsOf(service);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    expect(ids.at(-1)).not.toBe(playId(4));
  });

  it("keeps the next play after the server's plays, and every observation stays visible", async () => {
    const { service } = await openStoreWithServerPlays([1, 2, 4]);

    await service.savePlay(rushDraft(4));

    const plays = await service.listPlays();
    expect(plays.map(({ revision }) => revision)).toStrictEqual([1, 1, 1, 1]);
    expect(plays.at(-1)?.observation.segments).toStrictEqual([
      { kind: "rush", ballCarrier: { kind: "identified", playerId: "home-22" }, yards: 4 },
    ]);
  });

  it("appends after the last server play even when the known play numbers have gaps", async () => {
    const { service } = await openStoreWithServerPlays([1, 4]);

    expect(await service.savePlay(rushDraft(4))).toStrictEqual({ ok: true });

    expect(await idsOf(service)).toStrictEqual([playId(1), playId(4), playId(5)]);
  });

  it("avoids a play that the server reported after the capture was opened", async () => {
    const { store, service } = await openStoreWithServerPlays([]);
    const changes = {
      changes: [{ cursor: "opaque-cursor-4", gameRevision: 4, play: serverPlay(1) }],
      nextCursor: "opaque-cursor-4",
      gameRevision: 4,
      projection: { versions: { ...PROTOTYPE_VERSIONS, engine: ENGINE_VERSION } },
    };
    await syncServerState({
      store,
      gameId,
      apiBaseUrl: "/api",
      fetch: async () => new Response(JSON.stringify(changes), { status: 200 }),
    });

    await service.savePlay(rushDraft(4));

    const [command] = await store.listPendingCommands(gameId);
    expect(command?.target.playId).not.toBe(playId(1));
  });

  it("is still numbered by the revisions of the game when nothing collides", async () => {
    const { service } = await openStoreWithServerPlays([]);

    await service.savePlay(rushDraft(4));
    await service.correctPlay(playId(1), rushDraft(9), "Wrong yardage");
    await service.savePlay(rushDraft(2));

    expect(await idsOf(service)).toStrictEqual([playId(1), playId(3)]);
  });
});
