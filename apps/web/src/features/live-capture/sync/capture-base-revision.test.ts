import "fake-indexeddb/auto";
import type { GamePackage } from "@stats/contracts";
import { ENGINE_VERSION, PROTOTYPE_VERSIONS } from "@stats/domain";
import type { PlayDraft } from "@stats/domain";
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

const rushDraft = (yards: number): PlayDraft => ({
  family: "rush",
  period: 1,
  ballCarrier: { kind: "identified", playerId: "home-22" },
  yards,
});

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

/** A game prepared at revision 1 whose server state has caught up to revision 3. */
const openStoreCaughtUpTo = async (
  gameRevision: number,
): Promise<{ readonly store: CaptureStore; readonly service: CaptureService }> => {
  const databaseName = `capture-base-test-${++databaseCount}`;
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
  await store.saveServerState({
    gameId,
    cursor: `opaque-cursor-${gameRevision}`,
    gameRevision,
    plays: [],
  });
  const service = await store.openCaptureService(gameId);
  if (service === undefined) {
    throw new Error("Expected the prepared game to be available");
  }
  return { store, service };
};

const expectedRevisionsOf = async (store: CaptureStore): Promise<readonly number[]> =>
  (await store.listPendingCommands(gameId)).map(({ expectedGameRevision }) => expectedGameRevision);

describe("the game revision a new command is captured at", () => {
  it("is the revision of the server state the device has caught up to", async () => {
    const { store, service } = await openStoreCaughtUpTo(3);

    await service.savePlay(rushDraft(4));

    expect(await expectedRevisionsOf(store)).toStrictEqual([3]);
  });

  it("follows the server state while the capture is open, and leaves earlier commands as they were", async () => {
    const { store, service } = await openStoreCaughtUpTo(3);
    await service.savePlay(rushDraft(4));
    const changes = {
      changes: [{ cursor: "opaque-cursor-4", gameRevision: 4, play: otherDevicePlay }],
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
    await service.savePlay(rushDraft(7));

    expect(await expectedRevisionsOf(store)).toStrictEqual([3, 4]);
  });

  it("is the prepared revision when the device has no server state, or one that is older", async () => {
    const withoutState = await openStoreCaughtUpTo(1);
    await withoutState.service.savePlay(rushDraft(4));

    expect(await expectedRevisionsOf(withoutState.store)).toStrictEqual([1]);
  });

  it("is what the first request of a command captured after catching up expects of the server", async () => {
    const { store, service } = await openStoreCaughtUpTo(3);
    await service.savePlay(rushDraft(4));
    const headers: Headers[] = [];

    await syncOutbox({
      store,
      gameId,
      apiBaseUrl: "/api",
      fetch: async (_input, init) => {
        headers.push(new Headers(init?.headers));
        return new Response("{}", { status: 201, headers: { "x-game-revision": "4" } });
      },
    });

    expect(headers.map((sent) => sent.get("x-expected-game-revision"))).toStrictEqual(["3"]);
  });
});
