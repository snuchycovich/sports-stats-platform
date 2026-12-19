import "fake-indexeddb/auto";
import type { GamePackage } from "@stats/contracts";
import type { PlayDraft } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import { act, cleanup, configure, render, screen, waitFor, within } from "@testing-library/react";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openCaptureStore } from "./features/live-capture";

// The whole app runs in these tests; give each wait room when the suites run in parallel.
configure({ asyncUtilTimeout: 5000 });

const LOCAL_DATABASE = "statika-capture";
const { gameId } = referenceGameSetup;
const referencePackage: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };

const rushDraft = (yards: number): PlayDraft => ({
  family: "rush",
  period: 1,
  ballCarrier: { kind: "identified", playerId: "home-22" },
  yards,
});

/**
 * Replaces the network. Every create is acknowledged in turn, except the one numbered `held`
 * (from 1), whose answer waits until `release` is called.
 */
const serveApi = (held: number) => {
  let creates = 0;
  let release = (): void => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async (input, init) => {
        const url = new URL(String(input), window.location.href);
        if (url.pathname === `/api/games/${gameId}/package`) {
          return new Response(JSON.stringify(referencePackage), { status: 200 });
        }
        if (init?.method !== "POST") {
          return new Response("{}", { status: 404 });
        }
        creates += 1;
        const number = creates;
        if (number === held) {
          await released;
        }
        return new Response("{}", {
          status: 201,
          headers: { "x-game-revision": String(number + 1) },
        });
      },
    ),
  );
  return { release: () => release(), requests: () => creates };
};

/** A game prepared locally with `count` plays that the server has not seen. */
const seedPendingPlays = async (count: number): Promise<void> => {
  let commands = 0;
  const store = await openCaptureStore({
    databaseName: LOCAL_DATABASE,
    deviceId: "test-device",
    newCommandId: () => `seed-command-${++commands}`,
    now: () => "2026-12-15T12:00:00.000Z",
  });
  try {
    await store.prepareGame(referencePackage);
    await store.saveServerState({ gameId, cursor: "opaque-cursor-1", gameRevision: 1, plays: [] });
    const service = await store.openCaptureService(gameId);
    for (let play = 1; play <= count; play += 1) {
      await service?.savePlay(rushDraft(play + 3));
    }
  } finally {
    store.close();
  }
};

const openPage = async (): Promise<void> => {
  vi.resetModules();
  window.history.pushState({}, "", `/games/${encodeURIComponent(gameId)}/capture`);
  const { App } = await import("./app");
  render(<App />);
  await screen.findByRole("button", { name: "Rush" });
  // Let the route attach its listeners before a test fires an event.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const rows = () =>
  within(screen.getByRole("list", { name: "Recent plays" })).getAllByRole("listitem");

const comeOnline = async (): Promise<void> => {
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
};

beforeEach(() => {
  window.history.pushState({}, "", "/");
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await Dexie.delete(LOCAL_DATABASE);
});

describe("the sync state of a play while its request is in flight", () => {
  it("shows the play as pending as soon as its request is sent, and as synced when it is acknowledged", async () => {
    await seedPendingPlays(1);
    const api = serveApi(1);
    await openPage();

    await comeOnline();

    await waitFor(() => expect(api.requests()).toBe(1));
    await waitFor(() => expect(within(rows()[0] as HTMLElement).getByText("Pending")).toBeTruthy());
    expect(within(rows()[0] as HTMLElement).queryByText("Local")).toBeNull();
    api.release();
    await waitFor(() => expect(within(rows()[0] as HTMLElement).getByText("Synced")).toBeTruthy());
  }, 15_000);

  it("shows each play as synced as soon as it is acknowledged, before the run ends", async () => {
    await seedPendingPlays(2);
    const api = serveApi(2);
    await openPage();

    await comeOnline();

    await waitFor(() => expect(api.requests()).toBe(2));
    await waitFor(() => {
      const [first, second] = rows();
      expect(within(first as HTMLElement).getByText("Synced")).toBeTruthy();
      expect(within(second as HTMLElement).getByText("Pending")).toBeTruthy();
    });
    api.release();
    await waitFor(() => expect(within(rows()[1] as HTMLElement).getByText("Synced")).toBeTruthy());
  }, 15_000);

  it("refreshes a reopened game when its existing sync run finishes without a new trigger", async () => {
    await seedPendingPlays(1);
    const api = serveApi(1);
    await openPage();
    await comeOnline();

    try {
      await waitFor(() =>
        expect(within(rows()[0] as HTMLElement).getByText("Pending")).toBeTruthy(),
      );
      cleanup();
      const { App } = await import("./app");
      render(<App />);
      await screen.findByRole("button", { name: "Rush" });
      expect(within(rows()[0] as HTMLElement).getByText("Pending")).toBeTruthy();

      api.release();

      await waitFor(() =>
        expect(within(rows()[0] as HTMLElement).getByText("Synced")).toBeTruthy(),
      );
      expect(api.requests()).toBe(1);
    } finally {
      api.release();
    }
  }, 15_000);
});
