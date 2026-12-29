import { expect, test } from "@playwright/test";
import { serveGamePackages } from "./game-packages";

const FONT = "Atkinson Hyperlegible Next Variable";

test.beforeEach(async ({ context }) => {
  await serveGamePackages(context);
});

test("the interface font is served by the application and available offline", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);

  const family = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(family).toContain(FONT);

  await context.setOffline(true);
  await page.reload();
  const loaded = await page.evaluate(async (font) => {
    const faces = await document.fonts.load(`700 16px "${font}"`, "#81 Peña");
    return faces.map((face) => face.status);
  }, FONT);
  expect(loaded).toContain("loaded");
});
