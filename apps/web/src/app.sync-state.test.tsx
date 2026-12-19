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
  within,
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

const staleMessage = "The game has a newer revision than the expected one.";

type CreateAnswer =
  | { readonly kind: "acknowledged" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "stale" }
  | { readonly kind: "offline" };

/** Replaces the network. Every create is answered as `answer` says; the package is served. */
const serveApi = (answer: CreateAnswer) => {
  vi.stubGlobal(
    "fetch",
    vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async (input, init) => {
        const url = new URL(String(input), window.location.href);
        if (url.pathname === `/api/games/${gameId}/package`) {
          return new Response(JSON.stringify(referencePackage), { status: 200 });
        }
        if (answer.kind === "offline") {
          throw new TypeError("Failed to fetch");
        }
        if (init?.method !== "POST") {
          return new Response("{}", { status: 404 });
        }
        if (answer.kind === "unavailable") {
          return new Response("{}", { status: 503 });
        }
        if (answer.kind === "stale") {
          return new Response(
            JSON.stringify({
              error: {
                code: "stale_game_revision",
                message: staleMessage,
                current: { gameRevision: 5 },
              },
            }),
            { status: 409, headers: { "content-type": "application/json" } },
          );
        }
        return new Response("{}", { status: 201, headers: { "x-game-revision": "2" } });
      },
    ),
  );
};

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

const openPage = async (): Promise<void> => {
  vi.resetModules();
  window.history.pushState({}, "", captureRoute(gameId));
  const { App } = await import("./app");
  render(<App />);
  await screen.findByRole("button", { name: "Rush" });
  // Let the route attach its listeners before a test fires an event.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const recentPlays = () => within(screen.getByRole("list", { name: "Recent plays" }));

const comeOnline = async (): Promise<void> => {
  await act(async () => {
    window.dispatchEvent(new Event("online"));
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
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

describe("the synchronization state of the plays on screen", () => {
  it("shows a play captured on this device as local", async () => {
    serveApi({ kind: "acknowledged" });

    await openPage();

    const row = recentPlays().getByRole("listitem");
    expect(within(row).getByText("Local")).toBeTruthy();
  });

  it("shows it as pending when the server has not acknowledged it", async () => {
    serveApi({ kind: "unavailable" });
    await openPage();

    await comeOnline();

    await waitFor(() =>
      expect(within(recentPlays().getByRole("listitem")).getByText("Pending")).toBeTruthy(),
    );
  });

  it("shows it as synced once the server acknowledged it", async () => {
    serveApi({ kind: "acknowledged" });
    await openPage();

    await comeOnline();

    await waitFor(() =>
      expect(within(recentPlays().getByRole("listitem")).getByText("Synced")).toBeTruthy(),
    );
  });

  it("shows a refused play as a conflict, with the server's explanation and the local proposal", async () => {
    serveApi({ kind: "stale" });
    await openPage();
    const summary =
      within(recentPlays().getByRole("listitem")).getByText(/4\s*yards/).textContent ?? "";

    await comeOnline();

    await waitFor(() => {
      const row = within(recentPlays().getByRole("listitem"));
      expect(row.getByText("Conflict")).toBeTruthy();
      expect(row.getByText(staleMessage)).toBeTruthy();
      expect(row.getByRole("button", { name: "Review play 1" })).toBeTruthy();
      expect(row.getByText(summary)).toBeTruthy();
    });
  });

  it("keeps the state apart from the review state of the play", async () => {
    serveApi({ kind: "acknowledged" });
    await openPage();

    await comeOnline();

    await waitFor(() =>
      expect(within(recentPlays().getByRole("listitem")).getByText("Synced")).toBeTruthy(),
    );
    for (const reviewState of ["Draft", "Needs review", "Confirmed"]) {
      expect(within(recentPlays().getByRole("listitem")).queryByText(reviewState)).toBeNull();
    }
  });

  it("does not block capture while a conflict is open and the network is down", async () => {
    serveApi({ kind: "stale" });
    await openPage();
    await comeOnline();
    await waitFor(() =>
      expect(within(recentPlays().getByRole("listitem")).getByText("Conflict")).toBeTruthy(),
    );
    serveApi({ kind: "offline" });

    fireEvent.click(screen.getByRole("button", { name: "Rush" }));
    const carrier = screen.getByRole("combobox", { name: "Ball carrier" });
    const option = within(carrier).getByRole("option", { name: /home running back/i });
    if (!(option instanceof HTMLOptionElement)) {
      throw new Error("Expected a native roster option for the ball carrier");
    }
    fireEvent.change(carrier, { target: { value: option.value } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Rushing yards" }), {
      target: { value: "6" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save play" }));
    });

    await waitFor(() => expect(recentPlays().getAllByRole("listitem")).toHaveLength(2));
    const [first, second] = recentPlays().getAllByRole("listitem");
    expect(within(first as HTMLElement).getByText("Conflict")).toBeTruthy();
    expect(within(second as HTMLElement).getByText("Local")).toBeTruthy();
  });
});
