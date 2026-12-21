import "fake-indexeddb/auto";
import type { GamePackage } from "@stats/contracts";
import type { PlayDraft } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import type { CaptureService } from "../capture-service";
import { openCaptureStore } from "../dexie-capture-service";
import type { CaptureStore } from "../dexie-capture-service";
import { playRequestOf } from "./play-request";
import { sendPendingCommands } from "./send-pending-commands";

const gameId = referenceGameSetup.gameId;
const gamePackage: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };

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

const openPreparedStore = async (): Promise<CaptureStore> => {
  const databaseName = `outbox-tabs-test-${++databaseCount}`;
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

describe("the request of a command", () => {
  it("is kept as the first run fixed it, even when a second run built another one", async () => {
    const store = await openPreparedStore();
    await (await serviceOf(store)).savePlay(rushDraft(4));
    const [pending] = await store.listPendingEntries(gameId);
    if (pending === undefined) {
      throw new Error("Expected a pending command");
    }
    const first = playRequestOf(pending.command, 1);
    const second = playRequestOf(pending.command, 5);

    const inForceAfterFirst = await store.setCommandRequest(pending.command.commandId, first);
    const inForceAfterSecond = await store.setCommandRequest(pending.command.commandId, second);

    expect(inForceAfterFirst).toStrictEqual(first);
    expect(inForceAfterSecond).toStrictEqual(first);
    expect((await store.listPendingEntries(gameId))[0]?.request).toStrictEqual(first);
  });

  it("is the one already stored when a run worked from an older list of the pending commands", async () => {
    const store = await openPreparedStore();
    await (await serviceOf(store)).savePlay(rushDraft(4));
    const [pending] = await store.listPendingEntries(gameId);
    if (pending === undefined) {
      throw new Error("Expected a pending command");
    }
    const stored = playRequestOf(pending.command, 5);
    await store.setCommandRequest(pending.command.commandId, stored);
    const staleList: CaptureStore = {
      ...store,
      listPendingEntries: async () => [{ command: pending.command }],
    };
    const sent: { readonly headers: Headers }[] = [];

    await sendPendingCommands({
      store: staleList,
      gameId,
      apiBaseUrl: "/api",
      fetch: async (_input, init) => {
        sent.push({ headers: new Headers(init?.headers) });
        return new Response("{}", { status: 503 });
      },
    });

    expect(sent.map(({ headers }) => headers.get("x-expected-game-revision"))).toStrictEqual(["5"]);
    expect((await store.listPendingEntries(gameId))[0]?.request).toStrictEqual(stored);
  });
});

describe("two capture services on the same local database, as in two tabs", () => {
  it("number their commands and plays in the order that they are written, without repeating one", async () => {
    const store = await openPreparedStore();
    const tabA = await serviceOf(store);
    const tabB = await serviceOf(store);

    const first = await tabA.savePlay(rushDraft(4));
    const second = await tabB.savePlay(rushDraft(7));
    const third = await tabA.savePlay(rushDraft(2));

    expect([first.ok, second.ok, third.ok]).toStrictEqual([true, true, true]);
    const commands = await store.listPendingCommands(gameId);
    expect(commands.map(({ diagnostics }) => diagnostics.localSequence)).toStrictEqual([1, 2, 3]);
    expect(new Set(commands.map(({ target }) => target.playId)).size).toBe(3);
    expect(commands.map(({ commandId }) => commandId)).toStrictEqual([
      "cmd-0001",
      "cmd-0002",
      "cmd-0003",
    ]);
  });

  it("show every play that was written, after the next write of their own", async () => {
    const store = await openPreparedStore();
    const tabA = await serviceOf(store);
    const tabB = await serviceOf(store);
    await tabA.savePlay(rushDraft(4));

    await tabB.savePlay(rushDraft(7));

    expect(await tabB.listPlays()).toHaveLength(2);
  });
});
