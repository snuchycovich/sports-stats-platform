import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { REFERENCE_GAME_ID, serveGamePackages } from "./game-packages";

// Game packages come from the API over HTTP; tests answer those requests as the API would.
test.beforeEach(async ({ context }) => {
  await serveGamePackages(context);
});

const captureRoute = (gameId: string): string => `/games/${gameId}/capture`;

const CONTROLLED_TIMEOUT_MS = 10_000;

const isControlledByServiceWorker = (page: Page): Promise<boolean> =>
  page.evaluate(() => "serviceWorker" in navigator && navigator.serviceWorker.controller !== null);

const expectControlledByServiceWorker = async (page: Page): Promise<void> => {
  await expect
    .poll(() => isControlledByServiceWorker(page), {
      message: "the page should be controlled by a service worker",
      timeout: CONTROLLED_TIMEOUT_MS,
    })
    .toBe(true);
};

const homeTotals = (page: Page) =>
  page
    .getByRole("table", { name: "Team totals" })
    .getByRole("row", { name: /Reference Home/ })
    .getByRole("cell");

const recentPlays = (page: Page) =>
  page.getByRole("list", { name: "Recent plays" }).getByRole("listitem");

const recordRoster = async (page: Page, yards: string): Promise<void> => {
  await page.getByRole("button", { name: "Rush", exact: true }).click();
  await page
    .getByLabel("Ball carrier", { exact: true })
    .selectOption({ label: "#22 Home running back" });
  await page.getByLabel("Rushing yards", { exact: true }).fill(yards);
  await page.getByRole("button", { name: "Save play", exact: true }).click();
};

const connection = (page: Page, state: "Online" | "Offline") =>
  page.getByText(state, { exact: true });

test.describe("Offline capture", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("prepares the game from the API on first use", async ({ page }) => {
    const packageRequest = page.waitForRequest(
      (request) => new URL(request.url()).pathname.endsWith(`/games/${REFERENCE_GAME_ID}/package`),
      { timeout: 5000 },
    );

    await page.goto(captureRoute(REFERENCE_GAME_ID));

    await packageRequest;
    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Rush", exact: true })).toBeVisible();
  });

  test("reloads a prepared game offline, keeps capturing, and shows the connection state", async ({
    page,
    context,
  }) => {
    await page.goto(captureRoute(REFERENCE_GAME_ID));
    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
    await recordRoster(page, "6");
    await expect(recentPlays(page)).toHaveCount(1);
    await expectControlledByServiceWorker(page);
    await expect(connection(page, "Online")).toBeVisible();
    await expect(connection(page, "Offline")).toHaveCount(0);

    await context.setOffline(true);
    await page.reload();

    await expect(page).toHaveURL(captureRoute(REFERENCE_GAME_ID));
    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
    await expect(connection(page, "Offline")).toBeVisible();
    await expect(connection(page, "Online")).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText("Provisional");
    await expect(recentPlays(page)).toHaveCount(1);
    await expect(recentPlays(page).first()).toContainText("#22 Home running back");
    await expect(recentPlays(page).first()).toContainText("6 yards");
    await expect(homeTotals(page)).toHaveText(["1 for 6", "0/0, 0", "0", "6"]);

    await recordRoster(page, "3");
    await expect(recentPlays(page)).toHaveCount(2);
    await expect(homeTotals(page)).toHaveText(["2 for 9", "0/0, 0", "0", "9"]);
    await expect(connection(page, "Offline")).toBeVisible();

    await context.setOffline(false);

    await expect(connection(page, "Online")).toBeVisible();
    await expect(connection(page, "Offline")).toHaveCount(0);
    await expect(recentPlays(page)).toHaveCount(2);
    await expect(homeTotals(page)).toHaveText(["2 for 9", "0/0, 0", "0", "9"]);
    await expect(page.getByRole("status")).toContainText("Provisional");

    await page.reload();
    await expect(recentPlays(page)).toHaveCount(2);
    await expect(connection(page, "Online")).toBeVisible();
  });

  test("serves the application shell for any client-side route offline", async ({
    page,
    context,
  }) => {
    await page.goto(captureRoute(REFERENCE_GAME_ID));
    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
    await expectControlledByServiceWorker(page);

    await context.setOffline(true);
    await page.goto(captureRoute("unknown-game"));

    await expect(page).toHaveURL(captureRoute("unknown-game"));
    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
    // A game never prepared on this device cannot be downloaded offline.
    await expect(
      page.getByText("The game could not be loaded. Check the connection and try again.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(connection(page, "Offline")).toBeVisible();
  });
});

const LOCAL_DATABASE = "statika-capture";

/** Reads the number of pending commands straight from the local database. */
const pendingCommandCount = (page: Page): Promise<number> =>
  page.evaluate(
    (name) =>
      new Promise<number>((resolve, reject) => {
        const opening = indexedDB.open(name);
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const database = opening.result;
          const counting = database.transaction("outbox").objectStore("outbox").count();
          counting.onerror = () => reject(counting.error);
          counting.onsuccess = () => {
            database.close();
            resolve(counting.result);
          };
        };
      }),
    LOCAL_DATABASE,
  );

const closingSummary = (page: Page) => page.getByRole("dialog", { name: "Closing summary" });

const openClosingSummary = async (page: Page): Promise<void> => {
  const endCapture = page.getByRole("button", { name: "End capture", exact: true });
  await expect(endCapture).toBeVisible();
  await endCapture.click();
  await expect(closingSummary(page)).toBeVisible();
};

const expectPlayEntryAvailable = async (page: Page, available: boolean): Promise<void> => {
  const count = available ? 1 : 0;
  await expect(page.getByRole("button", { name: "Rush", exact: true })).toHaveCount(count);
  await expect(page.getByRole("button", { name: "Pass", exact: true })).toHaveCount(count);
};

const captureClosed = (page: Page) => page.getByText("Capture closed", { exact: true });

test.describe("Closing capture", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("keeps capture open when the closing summary is cancelled, then closes it when confirmed", async ({
    page,
  }) => {
    await page.goto(captureRoute(REFERENCE_GAME_ID));
    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
    await expectPlayEntryAvailable(page, true);

    await openClosingSummary(page);
    const summary = closingSummary(page);
    await expect(summary.getByText("0 uncertain plays", { exact: true })).toBeVisible();
    await expect(summary.getByRole("listitem")).toHaveCount(0);

    await summary.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(closingSummary(page)).toHaveCount(0);
    await expect(captureClosed(page)).toHaveCount(0);
    await expectPlayEntryAvailable(page, true);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
    await expect(captureClosed(page)).toHaveCount(0);
    await expectPlayEntryAvailable(page, true);

    await openClosingSummary(page);
    await closingSummary(page)
      .getByRole("button", { name: "Confirm end of capture", exact: true })
      .click();

    await expect(closingSummary(page)).toHaveCount(0);
    await expect(captureClosed(page)).toBeVisible();
    await expectPlayEntryAvailable(page, false);
    await expect(page.getByRole("button", { name: "End capture", exact: true })).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText("Provisional");
  });

  test("closes offline with an unresolved play and keeps it closed, reviewable, and provisional", async ({
    page,
    context,
  }) => {
    await page.goto(captureRoute(REFERENCE_GAME_ID));
    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
    await page.getByRole("button", { name: "Rush", exact: true }).click();
    await page.getByLabel("Unresolved jersey number", { exact: true }).fill("33");
    await page.getByLabel("Rushing yards", { exact: true }).fill("4");
    await page.getByRole("button", { name: "Save play", exact: true }).click();
    await expect(recentPlays(page)).toHaveCount(1);
    await expectControlledByServiceWorker(page);
    expect(await pendingCommandCount(page)).toBe(1);

    await context.setOffline(true);
    await expect(connection(page, "Offline")).toBeVisible();
    await openClosingSummary(page);

    const summary = closingSummary(page);
    await expect(summary.getByText("1 uncertain play", { exact: true })).toBeVisible();
    await expect(
      summary.getByRole("list", { name: "Affected plays" }).getByRole("listitem"),
    ).toHaveText(["Play 1"]);
    await expect(
      summary.getByRole("list", { name: "Uncertain plays by reason" }).getByRole("listitem"),
    ).toHaveText(["Unresolved player: 1", "Pending delivery: 1"]);

    await summary.getByRole("button", { name: "Confirm end of capture", exact: true }).click();
    await expect(captureClosed(page)).toBeVisible();
    expect(await pendingCommandCount(page)).toBe(1);

    await page.reload();

    await expect(page).toHaveURL(captureRoute(REFERENCE_GAME_ID));
    await expect(connection(page, "Offline")).toBeVisible();
    await expect(captureClosed(page)).toBeVisible();
    await expectPlayEntryAvailable(page, false);
    await expect(page.getByRole("button", { name: "End capture", exact: true })).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText("Provisional");
    await expect(recentPlays(page)).toHaveCount(1);
    await expect(page.getByRole("list", { name: "Issues" })).toContainText("Unresolved player");
    expect(await pendingCommandCount(page)).toBe(1);

    await page.getByRole("button", { name: "Review play 1", exact: true }).click();
    await expect(page.getByRole("region", { name: "Review play 1" })).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Review play 1" }).getByLabel("Unresolved jersey number", {
        exact: true,
      }),
    ).toHaveValue("33");
  });
});
