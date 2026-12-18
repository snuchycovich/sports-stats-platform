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
const play = (sequence: number): string => `${gameId}-play-${sequence}`;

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

const openPreparedStore = async (): Promise<{
  readonly store: CaptureStore;
  readonly databaseName: string;
  readonly service: CaptureService;
}> => {
  const databaseName = `sync-states-test-${++databaseCount}`;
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

const captureThreePlays = async (service: CaptureService): Promise<void> => {
  await service.savePlay(rushDraft(4));
  await service.savePlay(rushDraft(7));
  await service.savePlay(rushDraft(2));
};

type Answer =
  | { readonly kind: "acknowledged"; readonly revision: number }
  | { readonly kind: "refused"; readonly status: number; readonly code: string }
  | { readonly kind: "unreachable" };

const acknowledged = (revision: number): Answer => ({ kind: "acknowledged", revision });

/** A fake API that answers each create or correction with the next scripted answer. */
const createApi = (answers: readonly Answer[]) => {
  let creates = 0;
  const fetchFake = async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const answer = answers[creates++];
    if (answer === undefined || answer.kind === "unreachable" || init === undefined) {
      throw new TypeError("Failed to fetch");
    }
    if (answer.kind === "refused") {
      return new Response(
        JSON.stringify({ error: { code: answer.code, message: "The server refused it." } }),
        { status: answer.status, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("{}", {
      status: 201,
      headers: { "content-type": "application/json", "x-game-revision": String(answer.revision) },
    });
  };
  return { fetch: fetchFake };
};

const run = (store: CaptureStore, answers: readonly Answer[]) =>
  syncOutbox({ store, gameId, apiBaseUrl: "/api", fetch: createApi(answers).fetch });

describe("the sync state of each play", () => {
  it("is local for every play captured on this device and not yet sent", async () => {
    const { store, service } = await openPreparedStore();
    await captureThreePlays(service);

    expect(await store.listSyncStates(gameId)).toStrictEqual({
      [play(1)]: "local",
      [play(2)]: "local",
      [play(3)]: "local",
    });
  });

  it("is pending once a send was attempted and the server has not acknowledged it", async () => {
    const { store, service } = await openPreparedStore();
    await captureThreePlays(service);

    await run(store, [{ kind: "unreachable" }]);

    expect(await store.listSyncStates(gameId)).toStrictEqual({
      [play(1)]: "pending",
      [play(2)]: "local",
      [play(3)]: "local",
    });
  });

  it("is synced for the plays that the server acknowledged, and leaves their review state alone", async () => {
    const { store, service } = await openPreparedStore();
    await captureThreePlays(service);
    const revisionsBefore = await store.database.revisions.toArray();

    await run(store, [acknowledged(2), acknowledged(3)]);

    expect(await store.listSyncStates(gameId)).toStrictEqual({
      [play(1)]: "synced",
      [play(2)]: "synced",
      [play(3)]: "pending",
    });
    expect(await store.database.revisions.toArray()).toStrictEqual(revisionsBefore);
  });

  it("is conflict for a command that the server refused, and local for the commands held behind it", async () => {
    const { store, service } = await openPreparedStore();
    await captureThreePlays(service);

    await run(store, [
      acknowledged(2),
      { kind: "refused", status: 409, code: "stale_game_revision" },
    ]);

    expect(await store.listSyncStates(gameId)).toStrictEqual({
      [play(1)]: "synced",
      [play(2)]: "conflict",
      [play(3)]: "local",
    });
  });

  it("is that of the latest command of the play", async () => {
    const { store, service } = await openPreparedStore();
    await service.savePlay(rushDraft(4));
    await run(store, [acknowledged(2)]);
    expect(await store.listSyncStates(gameId)).toStrictEqual({ [play(1)]: "synced" });

    await service.correctPlay(play(1), rushDraft(9), "Wrong yardage");
    expect(await store.listSyncStates(gameId)).toStrictEqual({ [play(1)]: "local" });

    await run(store, [{ kind: "unreachable" }]);
    expect(await store.listSyncStates(gameId)).toStrictEqual({ [play(1)]: "pending" });

    await run(store, [acknowledged(3)]);
    expect(await store.listSyncStates(gameId)).toStrictEqual({ [play(1)]: "synced" });
  });

  it("counts a write acknowledged across a revision gap as synced, and keeps the commands behind it local", async () => {
    const { store, service } = await openPreparedStore();
    await captureThreePlays(service);

    await run(store, [acknowledged(3)]);

    expect(await store.hasOpenGap(gameId)).toBe(true);
    expect(await store.listSyncStates(gameId)).toStrictEqual({
      [play(1)]: "synced",
      [play(2)]: "local",
      [play(3)]: "local",
    });
  });

  it("survives a reload", async () => {
    const { store, databaseName, service } = await openPreparedStore();
    await captureThreePlays(service);
    await run(store, [acknowledged(2), { kind: "refused", status: 422, code: "invalid_payload" }]);
    const before = await store.listSyncStates(gameId);
    store.close();

    const reloaded = await openStoreNamed(databaseName);

    expect(await reloaded.listSyncStates(gameId)).toStrictEqual(before);
    expect(Object.values(before).sort()).toStrictEqual(["conflict", "local", "synced"]);
  });
});
