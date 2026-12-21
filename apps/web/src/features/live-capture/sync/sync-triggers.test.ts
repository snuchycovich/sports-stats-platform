import "fake-indexeddb/auto";
import type { GamePackage } from "@stats/contracts";
import type { PlayDraft } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CaptureService } from "../capture-service";
import { openCaptureStore } from "../dexie-capture-service";
import type { CaptureStore } from "../dexie-capture-service";
import { syncOutbox } from "./send-pending-commands";
import { startSyncController } from "./sync-controller";
import type { RunOutcome } from "./sync-controller";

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

const openCapture = async (): Promise<{
  readonly store: CaptureStore;
  readonly service: CaptureService;
}> => {
  let commands = 0;
  const store = await openCaptureStore({
    databaseName: `triggers-test-${++databaseCount}`,
    deviceId: "tablet-01",
    newCommandId: () => `cmd-${String(++commands).padStart(4, "0")}`,
    now: () => "2026-12-03T18:30:00.000Z",
  });
  openStores.push(store);
  await store.prepareGame(gamePackage);
  const service = await store.openCaptureService(gameId);
  if (service === undefined) {
    throw new Error("Expected the prepared game to be available");
  }
  return { store, service };
};

const createEvents = () => ({
  window: new EventTarget(),
  document: Object.assign(new EventTarget(), {
    visibilityState: "visible" as DocumentVisibilityState,
  }),
});

type Gate = { readonly opened: Promise<void>; readonly open: () => void };

const gate = (): Gate => {
  let open = (): void => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
};

const settle = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 20));
};

afterEach(() => {
  for (const store of openStores.splice(0)) {
    store.close();
  }
});

/** Counts the runs and how many of them were active at once. */
const countRuns = (run: () => Promise<RunOutcome>) => {
  const counts = { started: 0, active: 0, mostActive: 0 };
  return {
    counts,
    run: async () => {
      counts.started += 1;
      counts.active += 1;
      counts.mostActive = Math.max(counts.mostActive, counts.active);
      try {
        return await run();
      } finally {
        counts.active -= 1;
      }
    },
  };
};

describe("sync triggers with the outbox sender", () => {
  it("sends a command captured during a run in a single follow-up, whatever the triggers during that run, and never overlaps runs", async () => {
    const { store, service } = await openCapture();
    await store.saveServerState({ gameId, cursor: "opaque-cursor-1", gameRevision: 1, plays: [] });
    await service.savePlay(rushDraft(4));
    const firstRequestArrived = gate();
    const releaseFirstResponse = gate();
    const sentKeys: { readonly key: string; readonly revision: string }[] = [];
    let serverRevision = 1;
    let inFlight = 0;
    let mostInFlight = 0;
    const fetchFake = async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const headers = Object.fromEntries(new Headers(init?.headers).entries());
      sentKeys.push({
        key: headers["idempotency-key"] ?? "",
        revision: headers["x-expected-game-revision"] ?? "",
      });
      inFlight += 1;
      mostInFlight = Math.max(mostInFlight, inFlight);
      if (sentKeys.length === 1) {
        firstRequestArrived.open();
        await releaseFirstResponse.opened;
      }
      serverRevision += 1;
      inFlight -= 1;
      return new Response("{}", {
        status: 201,
        headers: { "content-type": "application/json", "x-game-revision": String(serverRevision) },
      });
    };
    const events = createEvents();
    const runs = countRuns(() =>
      syncOutbox({ store, gameId, apiBaseUrl: "/api", fetch: fetchFake }),
    );
    const controller = startSyncController({
      run: runs.run,
      events,
      onError: (error: unknown) => {
        throw error;
      },
    });

    events.window.dispatchEvent(new Event("online"));
    await firstRequestArrived.opened;
    await service.savePlay(rushDraft(7));
    events.window.dispatchEvent(new Event("online"));
    events.document.dispatchEvent(new Event("visibilitychange"));
    void controller.retry();
    void controller.retry();
    releaseFirstResponse.open();
    await vi.waitFor(() => expect(sentKeys).toHaveLength(2));
    await settle();

    expect(sentKeys).toStrictEqual([
      { key: "cmd-0001", revision: "1" },
      { key: "cmd-0002", revision: "2" },
    ]);
    expect(runs.counts.started).toBe(2);
    expect(runs.counts.mostActive).toBe(1);
    expect(mostInFlight).toBe(1);
    expect(await store.listPendingCommands(gameId)).toStrictEqual([]);
  });

  it("does not start a follow-up after a run stopped on a network failure", async () => {
    const { store, service } = await openCapture();
    await store.saveServerState({ gameId, cursor: "opaque-cursor-1", gameRevision: 1, plays: [] });
    await service.savePlay(rushDraft(4));
    const requestArrived = gate();
    const failResponse = gate();
    let attempts = 0;
    const unreachable = async (): Promise<Response> => {
      attempts += 1;
      requestArrived.open();
      await failResponse.opened;
      throw new TypeError("Failed to fetch");
    };
    const events = createEvents();
    const runs = countRuns(() =>
      syncOutbox({ store, gameId, apiBaseUrl: "/api", fetch: unreachable }),
    );
    startSyncController({
      run: runs.run,
      events,
      onError: (error: unknown) => {
        throw error;
      },
    });

    events.window.dispatchEvent(new Event("online"));
    await requestArrived.opened;
    await service.savePlay(rushDraft(7));
    events.window.dispatchEvent(new Event("online"));
    events.document.dispatchEvent(new Event("visibilitychange"));
    failResponse.open();
    await settle();

    expect(attempts).toBe(1);
    expect(runs.counts.started).toBe(1);
    expect(
      (await store.listPendingCommands(gameId)).map(({ commandId }) => commandId),
    ).toStrictEqual(["cmd-0001", "cmd-0002"]);
  });
});
