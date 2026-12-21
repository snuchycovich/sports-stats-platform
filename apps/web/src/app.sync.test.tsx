import "fake-indexeddb/auto";
import type { GamePackage } from "@stats/contracts";
import type { PlayDraft } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openCaptureStore } from "./features/live-capture";

// The whole app runs in these tests; give each wait room when the suites run in parallel.
configure({ asyncUtilTimeout: 5000 });

const LOCAL_DATABASE = "statika-capture";
const { gameId } = referenceGameSetup;
const referencePackage: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };

const rushDraft: PlayDraft = {
  family: "rush",
  period: 1,
  ballCarrier: { kind: "identified", playerId: "home-22" },
  yards: 4,
};

const captureRoute = (id: string): string => `/games/${encodeURIComponent(id)}/capture`;

/**
 * Replaces the network: the API serves the reference game's package, and answers every create
 * with `createStatus`; a 201 acknowledges revision 2, anything else leaves the command pending.
 */
const serveApi = (createStatus: number) => {
  const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
    async (input, init) => {
      const url = new URL(String(input), window.location.href);
      if (url.pathname === `/api/games/${gameId}/package`) {
        return new Response(JSON.stringify(referencePackage), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (init?.method === "POST" && url.pathname === `/api/games/${gameId}/plays`) {
        return new Response("{}", {
          status: createStatus,
          headers: { "content-type": "application/json", "x-game-revision": "2" },
        });
      }
      return new Response("{}", { status: 404 });
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  const creates = () =>
    fetchMock.mock.calls
      .filter(([, init]) => init?.method === "POST")
      .map(([input, init]) => ({
        path: new URL(String(input), window.location.href).pathname,
        key: new Headers(init?.headers).get("idempotency-key"),
        expectedGameRevision: new Headers(init?.headers).get("x-expected-game-revision"),
      }));
  return { creates };
};

const sentFirstCreate = [
  { path: `/api/games/${gameId}/plays`, key: "seed-command-1", expectedGameRevision: "1" },
];

/** A game prepared locally with one play that the server has not seen. */
const seedPendingPlay = async (): Promise<void> => {
  const store = await openCaptureStore({
    databaseName: LOCAL_DATABASE,
    deviceId: "test-device",
    newCommandId: () => "seed-command-1",
    now: () => "2026-12-15T12:00:00.000Z",
  });
  try {
    await store.prepareGame(referencePackage);
    await store.saveServerState({ gameId, cursor: "opaque-cursor-1", gameRevision: 1, plays: [] });
    await (await store.openCaptureService(gameId))?.savePlay(rushDraft);
  } finally {
    store.close();
  }
};

/** Loads the app as a fresh page would: module state, such as the open database, starts over. */
const openPage = async (path: string): Promise<void> => {
  vi.resetModules();
  window.history.pushState({}, "", path);
  const { App } = await import("./app");
  render(<App />);
  await screen.findByRole("button", { name: "Rush" });
  // Let the route attach its listeners before a test fires an event.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const comeOnline = (): void => {
  window.dispatchEvent(new Event("online"));
};

const returnToTab = (): void => {
  document.dispatchEvent(new Event("visibilitychange"));
};

const settle = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 50));
};

beforeEach(async () => {
  window.history.pushState({}, "", "/");
  await seedPendingPlay();
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await Dexie.delete(LOCAL_DATABASE);
});

describe("synchronization of the game that is open", () => {
  it("sends nothing when the game opens, and sends its pending command to the API when the browser comes online", async () => {
    const api = serveApi(201);

    await openPage(captureRoute(gameId));
    await settle();
    expect(api.creates()).toStrictEqual([]);
    comeOnline();

    await waitFor(() => expect(api.creates()).toStrictEqual(sentFirstCreate));
  });

  it("sends the pending command when the document becomes visible", async () => {
    const api = serveApi(201);
    await openPage(captureRoute(gameId));

    returnToTab();

    await waitFor(() => expect(api.creates()).toStrictEqual(sentFirstCreate));
  });

  it("sends the pending command when the operator asks to retry", async () => {
    const api = serveApi(201);
    await openPage(captureRoute(gameId));

    fireEvent.click(screen.getByRole("button", { name: "Retry sync" }));

    await waitFor(() => expect(api.creates()).toStrictEqual(sentFirstCreate));
  });

  it("keeps synchronizing after the operator closes live capture, in Review Mode", async () => {
    const api = serveApi(201);
    await openPage(captureRoute(gameId));
    fireEvent.click(screen.getByRole("button", { name: "End capture" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm end of capture" }));
    await screen.findByText("Capture closed");

    comeOnline();

    await waitFor(() => expect(api.creates()).toStrictEqual(sentFirstCreate));
  });

  describe("once the operator leaves the game", () => {
    /** A refused create leaves the command pending, so a restarted controller would resend it. */
    const attemptOnce = async (api: ReturnType<typeof serveApi>): Promise<void> => {
      comeOnline();
      await waitFor(() => expect(api.creates()).toStrictEqual(sentFirstCreate));
    };

    it("stops listening when the route is left", async () => {
      const api = serveApi(503);
      await openPage(captureRoute(gameId));
      await attemptOnce(api);

      cleanup();
      comeOnline();
      returnToTab();
      await settle();

      expect(api.creates()).toHaveLength(1);
    });

    it("stops listening to the old game when another game is opened", async () => {
      const api = serveApi(503);
      await openPage(captureRoute(gameId));
      await attemptOnce(api);

      await act(async () => {
        window.history.pushState({}, "", captureRoute("another-game"));
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      comeOnline();
      returnToTab();
      await settle();

      expect(api.creates()).toHaveLength(1);
    });
  });
});
