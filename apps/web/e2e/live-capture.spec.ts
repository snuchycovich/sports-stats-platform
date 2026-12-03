import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// The reference game served by the seed game package source (ISSUE-027 replaces it).
const REFERENCE_GAME_ID = "ref-game";
const HOME = "Reference Home";
const AWAY = "Reference Away";

const captureRoute = (gameId: string): string => `/games/${gameId}/capture`;

type Viewport = {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly columns: 1 | 2;
};

const viewports: readonly Viewport[] = [
  { name: "phone", width: 375, height: 812, columns: 1 },
  { name: "tablet", width: 768, height: 1024, columns: 2 },
  { name: "desktop", width: 1280, height: 800, columns: 2 },
];

const collectConsoleErrors = (page: Page): readonly string[] => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
};

const expectNoHorizontalScroll = async (page: Page): Promise<void> => {
  const { documentWidth, viewportWidth } = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(documentWidth).toBeLessThanOrEqual(viewportWidth);
};

for (const viewport of viewports) {
  test.describe(`Live capture at ${viewport.width}×${viewport.height} (${viewport.name})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("redirects / to the reference game's capture route", async ({ page }) => {
      await page.goto("/");

      await expect(page).toHaveURL(captureRoute(REFERENCE_GAME_ID));
    });

    test("shows the app name in a banner without a heading", async ({ page }) => {
      await page.goto(captureRoute(REFERENCE_GAME_ID));
      const banner = page.getByRole("banner");

      await expect(banner).toBeVisible();
      await expect(banner).not.toHaveText("");
      await expect(banner.getByRole("heading")).toHaveCount(0);
    });

    test("shows the reference game's teams, situation, and provisional status", async ({
      page,
    }) => {
      const errors = collectConsoleErrors(page);
      await page.goto(captureRoute(REFERENCE_GAME_ID));

      await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
      const teams = page.getByRole("region", { name: "Teams" });
      await expect(teams.getByText(HOME, { exact: true })).toBeVisible();
      await expect(teams.getByText(AWAY, { exact: true })).toBeVisible();
      const situation = page.getByRole("region", { name: "Situation" });
      await expect(situation.getByText("1st & 10", { exact: true })).toBeVisible();
      await expect(situation.getByText(`${HOME} 25`, { exact: true })).toBeVisible();
      await expect(page.getByRole("status")).toContainText("Provisional");
      expect(errors).toStrictEqual([]);
    });

    test("does not scroll horizontally", async ({ page }) => {
      await page.goto(captureRoute(REFERENCE_GAME_ID));
      await expect(page.getByRole("region", { name: "Situation" })).toBeVisible();

      await expectNoHorizontalScroll(page);
    });

    test(`lays out teams and situation in ${viewport.columns} column(s)`, async ({ page }) => {
      await page.goto(captureRoute(REFERENCE_GAME_ID));
      const teamsRegion = page.getByRole("region", { name: "Teams" });
      const situationRegion = page.getByRole("region", { name: "Situation" });
      await expect(teamsRegion).toBeVisible();
      await expect(situationRegion).toBeVisible();
      const teams = await teamsRegion.boundingBox();
      const situation = await situationRegion.boundingBox();

      expect(teams).not.toBeNull();
      expect(situation).not.toBeNull();
      const teamsBox = teams ?? { x: 0, y: 0, width: 0, height: 0 };
      const situationBox = situation ?? { x: 0, y: 0, width: 0, height: 0 };
      if (viewport.columns === 1) {
        expect(situationBox.y).toBeGreaterThanOrEqual(teamsBox.y + teamsBox.height);
      } else {
        expect(situationBox.x).toBeGreaterThanOrEqual(teamsBox.x + teamsBox.width);
        expect(situationBox.y).toBe(teamsBox.y);
      }
    });

    test("shows Game not found for an unknown game ID", async ({ page }) => {
      await page.goto(captureRoute("unknown-game"));

      await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
      await expect(page.getByText("Game not found", { exact: true })).toBeVisible();
      await expect(page.getByRole("region", { name: "Teams" })).toHaveCount(0);
      await expectNoHorizontalScroll(page);
    });
  });
}
