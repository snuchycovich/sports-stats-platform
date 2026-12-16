import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { REFERENCE_GAME_ID, serveGamePackages } from "./game-packages";

const HOME = "Reference Home";
const AWAY = "Reference Away";

// Game packages come from the API over HTTP; tests answer those requests as the API would.
test.beforeEach(async ({ context }) => {
  await serveGamePackages(context);
});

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

const WRITE_FAILURE_FLAG = "__failIndexedDbWrites";

/** Makes IndexedDB writes fail with a quota error while the flag is set on the page. */
const installWriteFailureSwitch = async (page: Page): Promise<void> => {
  await page.addInitScript((flag) => {
    const original = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore["add"]>
    ) {
      if (Reflect.get(window, flag) === true) {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      }
      return Reflect.apply(original, this, args);
    };
  }, WRITE_FAILURE_FLAG);
};

const setWriteFailures = (page: Page, failing: boolean): Promise<void> =>
  page.evaluate(
    ([flag, value]) => {
      Reflect.set(window, flag, value);
    },
    [WRITE_FAILURE_FLAG, failing] as const,
  );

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

test.describe("Live capture persistence", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("restores the game, plays, history, and totals after a reload", async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.goto(captureRoute(REFERENCE_GAME_ID));
    await recordRoster(page, "6");
    await expect(recentPlays(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Review play 1", exact: true }).click();
    const review = page.getByRole("region", { name: "Review play 1" });
    await review.getByLabel("Rushing yards", { exact: true }).fill("9");
    await review.getByLabel("Correction reason", { exact: true }).fill("Wrong yardage");
    await review.getByRole("button", { name: "Save correction", exact: true }).click();
    await expect(recentPlays(page).first()).toContainText("9 yards");

    await page.reload();

    await expect(page).toHaveURL(captureRoute(REFERENCE_GAME_ID));
    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Teams" }).getByText(HOME, { exact: true }),
    ).toBeVisible();
    await expect(recentPlays(page)).toHaveCount(1);
    await expect(recentPlays(page).first()).toContainText("#22 Home running back");
    await expect(recentPlays(page).first()).toContainText("9 yards");
    await expect(homeTotals(page)).toHaveText(["1 for 9", "0/0, 0", "0", "9"]);
    const situation = page.getByRole("region", { name: "Situation" });
    await expect(situation.getByText("2nd & 1", { exact: true })).toBeVisible();
    await expect(situation.getByText(`${HOME} 34`, { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Review play 1", exact: true }).click();
    const history = page.getByRole("list", { name: "Revision history" }).getByRole("listitem");
    await expect(history).toHaveCount(2);
    await expect(history.nth(0)).toContainText("Revision 1");
    await expect(history.nth(0)).toContainText("6 yards");
    await expect(history.nth(1)).toContainText("Revision 2");
    await expect(history.nth(1)).toContainText("9 yards");
    await expect(history.nth(1)).toContainText("Wrong yardage");

    await recordRoster(page, "4");
    await expect(recentPlays(page)).toHaveCount(2);
    await expect(homeTotals(page)).toHaveText(["2 for 13", "0/0, 0", "1", "13"]);

    await page.reload();
    await expect(recentPlays(page)).toHaveCount(2);
    await expect(homeTotals(page)).toHaveText(["2 for 13", "0/0, 0", "1", "13"]);
    expect(errors).toStrictEqual([]);
  });

  test("reports a failed IndexedDB write and keeps the input, plays, and totals", async ({
    page,
  }) => {
    await installWriteFailureSwitch(page);
    await page.goto(captureRoute(REFERENCE_GAME_ID));
    await expect(page.getByRole("button", { name: "Rush", exact: true })).toBeVisible();
    await setWriteFailures(page, true);

    await recordRoster(page, "6");

    await expect(page.getByRole("alert").filter({ hasText: /could not be saved/i })).toBeVisible();
    await expect(page.getByLabel("Ball carrier", { exact: true })).toHaveValue("home-22");
    await expect(page.getByLabel("Rushing yards", { exact: true })).toHaveValue("6");
    await expect(page.getByRole("button", { name: "Save play", exact: true })).toBeVisible();
    await expect(page.getByRole("list", { name: "Recent plays" })).toHaveCount(0);
    await expect(page.getByText("No plays recorded yet.")).toBeVisible();
    await expect(homeTotals(page)).toHaveText(["0 for 0", "0/0, 0", "0", "0"]);
    await expect(page.getByRole("list", { name: "Issues" })).toHaveCount(0);

    await page.reload();
    await expect(page.getByText("No plays recorded yet.")).toBeVisible();
    await expect(homeTotals(page)).toHaveText(["0 for 0", "0/0, 0", "0", "0"]);
  });

  test("saves the retained input once writes work again", async ({ page }) => {
    await installWriteFailureSwitch(page);
    await page.goto(captureRoute(REFERENCE_GAME_ID));
    await expect(page.getByRole("button", { name: "Rush", exact: true })).toBeVisible();
    await setWriteFailures(page, true);
    await recordRoster(page, "6");
    await expect(page.getByRole("alert").filter({ hasText: /could not be saved/i })).toBeVisible();

    await setWriteFailures(page, false);
    await page.getByRole("button", { name: "Save play", exact: true }).click();

    await expect(recentPlays(page)).toHaveCount(1);
    await expect(recentPlays(page).first()).toContainText("6 yards");
    await expect(homeTotals(page)).toHaveText(["1 for 6", "0/0, 0", "0", "6"]);
    await expect(page.getByRole("alert").filter({ hasText: /could not be saved/i })).toHaveCount(0);
    await page.reload();
    await expect(recentPlays(page)).toHaveCount(1);
  });
});
