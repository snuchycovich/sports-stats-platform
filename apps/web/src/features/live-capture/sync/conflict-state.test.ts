import "fake-indexeddb/auto";
import type { GamePackage } from "@stats/contracts";
import type { PlayDraft } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import type { CaptureService } from "../capture-service";
import { openCaptureStore } from "../dexie-capture-service";
import type { CaptureStore } from "../dexie-capture-service";
import { syncOutbox } from "./send-pending-commands";

const gameId = referenceGameSetup.gameId;
const gamePackage: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };
const playId = (sequence: number): string => `${gameId}-play-${sequence}`;

const noReasons = {
  missing_details: 0,
  unresolved_identity: 0,
  inconsistent_consequence: 0,
  unsupported_consequence: 0,
  sync_conflict: 0,
  pending_delivery: 0,
};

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

/** A device whose only play was refused by the server with a 409. */
const openStoreWithConflictOnFirstPlay = async (): Promise<{
  readonly store: CaptureStore;
  readonly service: CaptureService;
}> => {
  const databaseName = `conflict-state-test-${++databaseCount}`;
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
  await syncOutbox({
    store,
    gameId,
    apiBaseUrl: "/api",
    fetch: async () =>
      new Response(
        JSON.stringify({ error: { code: "stale_game_revision", message: "The game moved on." } }),
        { status: 409, headers: { "content-type": "application/json" } },
      ),
  });
  return { store, service };
};

describe("a play whose command is a conflict", () => {
  it("stays a conflict when the operator captures another command for the same play", async () => {
    const { store, service } = await openStoreWithConflictOnFirstPlay();

    await service.correctPlay(playId(1), rushDraft(9), "Wrong yardage");

    expect(await store.listSyncStates(gameId)).toStrictEqual({ [playId(1)]: "conflict" });
    expect(await store.listConflicts(gameId)).toHaveLength(1);
  });

  it("is counted as a sync conflict, and not as pending delivery, in the closing summary", async () => {
    const { store, service } = await openStoreWithConflictOnFirstPlay();

    await service.correctPlay(playId(1), rushDraft(9), "Wrong yardage");

    expect(await store.getUncertaintySummary(gameId)).toStrictEqual({
      playCount: 1,
      playIds: [playId(1)],
      reasons: { ...noReasons, sync_conflict: 1 },
    });
  });

  it("does not change the state of the other plays", async () => {
    const { store, service } = await openStoreWithConflictOnFirstPlay();

    await service.correctPlay(playId(1), rushDraft(9), "Wrong yardage");
    await service.savePlay(rushDraft(2));

    expect(await store.listSyncStates(gameId)).toStrictEqual({
      [playId(1)]: "conflict",
      [playId(3)]: "local",
    });
    expect(await store.getUncertaintySummary(gameId)).toStrictEqual({
      playCount: 2,
      playIds: [playId(1), playId(3)],
      reasons: { ...noReasons, sync_conflict: 1, pending_delivery: 1 },
    });
  });
});
