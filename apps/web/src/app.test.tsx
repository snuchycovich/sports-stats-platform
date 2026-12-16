import "fake-indexeddb/auto";
import type { GamePackage } from "@stats/contracts";
import { referenceGameSetup } from "@stats/test-fixtures";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openCaptureStore } from "./features/live-capture";
import { labels } from "./features/live-capture/labels";

const LOCAL_DATABASE = "statika-capture";
const { gameId } = referenceGameSetup;
const referencePackage: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };

const copyOf = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

const jsonResponse = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const notFound = (): Response =>
  jsonResponse(404, { error: { code: "not_found", message: "The game is not prepared." } });

type Server = (url: URL) => Promise<Response>;

/** Replaces the network; every request URL is resolved against the page, as a browser would. */
const serveWith = (server: Server) => {
  const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>(async (input) =>
    server(new URL(input instanceof Request ? input.url : String(input), window.location.href)),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

/** Serves the reference game's package as the API does, and a 404 for any other game. */
const apiServer: Server = async (url) =>
  url.pathname.endsWith(`/games/${gameId}/package`)
    ? jsonResponse(200, referencePackage)
    : notFound();

const networkDown: Server = async () => {
  throw new TypeError("Failed to fetch");
};

const requestedPaths = (fetchMock: ReturnType<typeof serveWith>): readonly string[] =>
  fetchMock.mock.calls.map(
    ([input]) =>
      new URL(input instanceof Request ? input.url : String(input), window.location.href).pathname,
  );

/** Loads the app as a fresh page would: module state, such as the open database, starts over. */
const openPage = async (path: string): Promise<void> => {
  vi.resetModules();
  window.history.pushState({}, "", path);
  const { App } = await import("./app");
  render(<App />);
};

const captureRoute = (id: string): string => `/games/${encodeURIComponent(id)}/capture`;

const storedPackage = async (id: string): Promise<GamePackage | undefined> => {
  const store = await openCaptureStore({
    databaseName: LOCAL_DATABASE,
    deviceId: "test-device",
    newCommandId: () => "test-command",
    now: () => "2026-12-15T12:00:00.000Z",
  });
  try {
    return await store.loadGamePackage(id);
  } finally {
    store.close();
  }
};

const captureOpen = () => screen.findByRole("button", { name: "Rush" });

const expectCaptureBlocked = () => {
  expect(screen.queryByRole("button", { name: "Rush" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Pass" })).toBeNull();
};

beforeEach(() => {
  window.history.pushState({}, "", "/");
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await Dexie.delete(LOCAL_DATABASE);
});

describe("preparing a game from the API on first use", () => {
  it("requests the package of the game in the URL", async () => {
    const fetchMock = serveWith(apiServer);

    await openPage(captureRoute(gameId));
    await captureOpen();

    expect(requestedPaths(fetchMock).filter((path) => path.endsWith("/package"))).toStrictEqual([
      expect.stringMatching(new RegExp(`/games/${gameId}/package$`)),
    ]);
  });

  it("opens capture with the downloaded game", async () => {
    serveWith(apiServer);

    await openPage(captureRoute(gameId));
    await captureOpen();

    const teams = screen.getByRole("region", { name: "Teams" });
    expect(within(teams).getByText("Reference Home", { exact: true })).toBeTruthy();
    expect(within(teams).getByText("Reference Away", { exact: true })).toBeTruthy();
  });

  it("saves the downloaded package locally", async () => {
    serveWith(apiServer);

    await openPage(captureRoute(gameId));
    await captureOpen();

    expect(await storedPackage(gameId)).toStrictEqual(copyOf(referencePackage));
  });

  it("shows the game revision and the rule version references", async () => {
    serveWith(apiServer);

    await openPage(captureRoute(gameId));
    const gamePackage = await screen.findByRole("region", { name: "Game package" });

    expect(
      within(gamePackage)
        .getAllByRole("term")
        .map((term) => term.textContent),
    ).toStrictEqual(["Game revision", "Ruleset", "Statistical policy"]);
    expect(
      within(gamePackage)
        .getAllByRole("definition")
        .map((definition) => definition.textContent),
    ).toStrictEqual(["1", "prototype-tackle/0.1.0", "prototype-rush-pass/0.1.0"]);
  });

  it("reopens the saved game when the network is unavailable", async () => {
    serveWith(apiServer);
    await openPage(captureRoute(gameId));
    await captureOpen();
    cleanup();

    serveWith(networkDown);
    await openPage(captureRoute(gameId));

    await captureOpen();
    const teams = screen.getByRole("region", { name: "Teams" });
    expect(within(teams).getByText("Reference Home", { exact: true })).toBeTruthy();
  });
});

const withoutRosters = Object.fromEntries(
  Object.entries(referenceGameSetup).filter(([key]) => key !== "rosters"),
);

describe.each([
  {
    name: "a package missing required data",
    server: (async () => jsonResponse(200, { setup: withoutRosters, gameRevision: 1 })) as Server,
    message: labels.invalidPackage,
  },
  {
    name: "a 404 from the API",
    server: (async () => notFound()) as Server,
    message: labels.gameNotFound,
  },
  { name: "a network failure", server: networkDown, message: labels.gameUnavailable },
])("with $name", ({ server, message }) => {
  it("asks the API for the package", async () => {
    const fetchMock = serveWith(server);

    await openPage(captureRoute(gameId));
    await screen.findByText(message);

    expect(
      requestedPaths(fetchMock).some((path) => path.endsWith(`/games/${gameId}/package`)),
    ).toBe(true);
  });

  it("keeps capture blocked and saves no package", async () => {
    serveWith(server);

    await openPage(captureRoute(gameId));
    await screen.findByText(message);

    expectCaptureBlocked();
    await waitFor(async () => expect(await storedPackage(gameId)).toBeUndefined());
  });
});
