import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { serveGamePackages } from "./game-packages";

const MINIMUM_TARGET_PX = 48;

test.beforeEach(async ({ context }) => {
  await serveGamePackages(context);
});

const contrastButton = (page: Page) =>
  page.getByRole("banner").getByRole("button", { name: "High contrast" });

/** Records the contrast mode at the moment the application first appears in the page. */
const recordFirstContrast = (page: Page): Promise<unknown> =>
  page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      if (document.querySelector("#root")?.hasChildNodes() === true) {
        const root = document.documentElement;
        root.dataset["firstContrast"] = root.dataset["contrast"] ?? "standard";
        observer.disconnect();
      }
    });
    observer.observe(document, { childList: true, subtree: true });
  });

test("high contrast is turned on from the keyboard and kept after an offline reload", async ({
  page,
  context,
}) => {
  await recordFirstContrast(page);
  await page.goto("/");
  await expect(contrastButton(page)).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("body")).toHaveCSS("color", "rgb(15, 23, 42)");

  await contrastButton(page).focus();
  await page.keyboard.press("Space");
  await expect(contrastButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("body")).toHaveCSS("color", "rgb(0, 0, 0)");

  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();

  await expect(contrastButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("body")).toHaveCSS("color", "rgb(0, 0, 0)");
  // The mode is set before the first render, so the standard colors never flash.
  await expect(page.locator("html")).toHaveAttribute("data-first-contrast", "high");
});

test("the first visit follows the system contrast preference", async ({ page }) => {
  await page.emulateMedia({ contrast: "more" });
  await page.goto("/");

  await expect(contrastButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("body")).toHaveCSS("color", "rgb(0, 0, 0)");
});

test("the high-contrast control fits a phone and meets the touch target size", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await expect(contrastButton(page)).toBeVisible();

  const box = await contrastButton(page).boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(MINIMUM_TARGET_PX);
  expect(box?.height).toBeGreaterThanOrEqual(MINIMUM_TARGET_PX);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});
