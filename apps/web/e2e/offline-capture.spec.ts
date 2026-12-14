import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// The reference game served by the seed game package source (ISSUE-027 replaces it).
const REFERENCE_GAME_ID = "ref-game";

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
    await expect(page.getByText("Game not found", { exact: true })).toBeVisible();
    await expect(connection(page, "Offline")).toBeVisible();
  });
});
