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

const openPreparedStore = async (): Promise<{
  readonly store: CaptureStore;
  readonly service: CaptureService;
}> => {
  const databaseName = `closing-summary-test-${++databaseCount}`;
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
  return { store, service };
};

type Answer = { readonly status: number; readonly revision?: number; readonly code?: string };

/** A fake API that answers each create or correction with the next scripted answer. */
const createFetch = (answers: readonly Answer[]): typeof fetch => {
  let creates = 0;
  return async () => {
    const answer = answers[creates++];
    if (answer === undefined) {
      throw new TypeError("Failed to fetch");
    }
    return new Response(
      answer.code === undefined
        ? "{}"
        : JSON.stringify({ error: { code: answer.code, message: "The server refused it." } }),
      {
        status: answer.status,
        headers: {
          "content-type": "application/json",
          ...(answer.revision === undefined ? {} : { "x-game-revision": String(answer.revision) }),
        },
      },
    );
  };
};

const send = (store: CaptureStore, answers: readonly Answer[]) =>
  syncOutbox({ store, gameId, apiBaseUrl: "/api", fetch: createFetch(answers) });

describe("the closing summary after synchronization", () => {
  it("does not count a play that the server acknowledged as pending delivery", async () => {
    const { store, service } = await openPreparedStore();
    await service.savePlay(rushDraft(4));
    await service.savePlay(rushDraft(7));

    await send(store, [{ status: 201, revision: 2 }]);

    expect(await store.getUncertaintySummary(gameId)).toStrictEqual({
      playCount: 1,
      playIds: [playId(2)],
      reasons: { ...noReasons, pending_delivery: 1 },
    });
  });

  it("is empty once every play was acknowledged", async () => {
    const { store, service } = await openPreparedStore();
    await service.savePlay(rushDraft(4));
    await service.savePlay(rushDraft(7));

    await send(store, [
      { status: 201, revision: 2 },
      { status: 201, revision: 3 },
    ]);

    expect(await store.getUncertaintySummary(gameId)).toStrictEqual({
      playCount: 0,
      playIds: [],
      reasons: noReasons,
    });
  });

  it("counts a refused play as a sync conflict, and the plays held behind it as pending delivery", async () => {
    const { store, service } = await openPreparedStore();
    await service.savePlay(rushDraft(4));
    await service.savePlay(rushDraft(7));
    await service.savePlay(rushDraft(2));

    await send(store, [
      { status: 201, revision: 2 },
      { status: 409, code: "stale_game_revision" },
    ]);

    expect(await store.getUncertaintySummary(gameId)).toStrictEqual({
      playCount: 2,
      playIds: [playId(2), playId(3)],
      reasons: { ...noReasons, sync_conflict: 1, pending_delivery: 1 },
    });
  });

  it("counts an acknowledged play again while its correction has not been sent", async () => {
    const { store, service } = await openPreparedStore();
    await service.savePlay(rushDraft(4));
    await send(store, [{ status: 201, revision: 2 }]);

    await service.correctPlay(playId(1), rushDraft(9), "Wrong yardage");

    expect(await store.getUncertaintySummary(gameId)).toStrictEqual({
      playCount: 1,
      playIds: [playId(1)],
      reasons: { ...noReasons, pending_delivery: 1 },
    });
  });
});
