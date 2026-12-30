import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import axe from "axe-core";

// The gallery shows every shared component with its states. Only the e2e build contains it.
const GALLERY = "/design-system.html";
const MINIMUM_TARGET_PX = 48;
const COMPONENTS = ["Button", "IconButton", "Input", "StatusBadge", "List", "Tabs", "Dialog"];
// Capture components, built on the shared ones in #94.
const CAPTURE_COMPONENTS = [
  "SituationBar",
  "ActionPad",
  "PlayerPicker",
  "YardsInput",
  "PlayTimeline",
  "UncertaintyBadges",
];
const UNCERTAINTY_REASONS = [
  "Missing details",
  "Unresolved player",
  "Does not match the observed situation",
  "Unsupported consequence",
  "Sync conflict",
  "Pending delivery",
];
const STATES = [
  "Minimal details",
  "Needs details",
  "Details complete",
  "Draft",
  "Needs review",
  "Confirmed",
  "Local",
  "Pending",
  "Synced",
  "Conflict",
  "In progress",
  "Closed",
  "Provisional",
  "Validated",
  "Uncertain",
];

const section = (page: Page, name: string): Locator =>
  page.getByRole("region", { name, exact: true });

const openGallery = async (page: Page): Promise<void> => {
  await page.goto(GALLERY);
  await expect(page.getByRole("heading", { level: 1, name: "Design system" })).toBeVisible();
};

const dialogOpener = (page: Page): Locator =>
  section(page, "Dialog").getByRole("button", { name: "Open dialog" });

const openDialog = async (page: Page): Promise<Locator> => {
  await dialogOpener(page).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  return dialog;
};

/** The rules that the page breaks, with the elements concerned. */
const accessibilityViolations = async (page: Page) => {
  await page.evaluate(axe.source);
  return page.evaluate(async () => {
    const { violations } = await (window as unknown as { axe: typeof axe }).axe.run();
    return violations.map(({ id, nodes }) => ({ id, elements: nodes.map(({ html }) => html) }));
  });
};

/** The visible controls smaller than the minimum touch target. */
const smallTargets = (scope: Locator) =>
  scope.locator("button, input, [role=tab]").evaluateAll(
    (controls, minimum) =>
      controls
        .map((control) => ({
          name: control.getAttribute("aria-label") ?? control.textContent,
          width: control.getBoundingClientRect().width,
          height: control.getBoundingClientRect().height,
        }))
        .filter(({ width, height }) => width > 0 && (width < minimum || height < minimum)),
    MINIMUM_TARGET_PX,
  );

/** The visible buttons whose text does not fit inside them. */
const clippedButtons = (scope: Locator) =>
  scope
    .locator("button")
    .evaluateAll((buttons) =>
      buttons
        .filter((button) => button.clientWidth > 0 && button.scrollWidth > button.clientWidth)
        .map((button) => button.getAttribute("aria-label") ?? button.textContent),
    );

test.describe("the design system gallery", () => {
  test("shows every shared component and every state of the domain model", async ({ page }) => {
    await openGallery(page);

    for (const name of [...COMPONENTS, ...CAPTURE_COMPONENTS]) {
      await expect(section(page, name), name).toBeVisible();
    }
    for (const reason of UNCERTAINTY_REASONS) {
      await expect(
        section(page, "UncertaintyBadges").getByText(reason, { exact: true }),
        reason,
      ).toBeVisible();
    }
    for (const state of STATES) {
      await expect(
        section(page, "StatusBadge").getByText(state, { exact: true }),
        state,
      ).toBeVisible();
    }
  });

  for (const { device, viewport } of [
    { device: "phone", viewport: { width: 375, height: 812 } },
    { device: "tablet", viewport: { width: 1024, height: 768 } },
    { device: "desktop", viewport: { width: 1440, height: 900 } },
  ]) {
    for (const contrast of ["standard", "high"] as const) {
      test(`has no accessibility violation on a ${device} in ${contrast} contrast`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await openGallery(page);
        if (contrast === "high") {
          await page.getByRole("button", { name: "High contrast" }).click();
        }
        await expect(page.locator("html")).toHaveAttribute("data-contrast", contrast);

        expect(await accessibilityViolations(page)).toStrictEqual([]);

        await openDialog(page);
        expect(await accessibilityViolations(page)).toStrictEqual([]);
      });
    }

    test(`meets the touch target size on a ${device} without scrolling sideways`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await openGallery(page);

      expect(await smallTargets(page.locator("body"))).toStrictEqual([]);
      expect(await clippedButtons(page.locator("body"))).toStrictEqual([]);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBe(0);

      expect(await smallTargets(await openDialog(page))).toStrictEqual([]);
    });
  }

  test("keeps the focus inside an open dialog, then returns it", async ({ page }) => {
    await openGallery(page);
    const dialog = await openDialog(page);

    const controls = await dialog.locator("button, input, [role=tab]").count();
    for (let press = 0; press <= controls + 1; press += 1) {
      await page.keyboard.press("Tab");
      await expect(dialog.locator(":focus")).toHaveCount(1);
    }
    await page.keyboard.press("Escape");

    await expect(dialog).toHaveCount(0);
    await expect(dialogOpener(page)).toBeFocused();
  });

  test("scrolls a long dialog under a title that stays visible", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 600 });
    await openGallery(page);
    const dialog = await openDialog(page);

    const lastItem = dialog.getByRole("listitem").last();
    await expect(lastItem).not.toBeInViewport();
    await lastItem.scrollIntoViewIfNeeded();

    await expect(lastItem).toBeInViewport();
    await expect(dialog.getByRole("heading")).toBeInViewport();
    await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport();
  });

  test("changes tabs with the arrow keys", async ({ page }) => {
    await openGallery(page);
    const tabs = section(page, "Tabs").getByRole("tab");
    await tabs.first().focus();

    await page.keyboard.press("ArrowRight");

    await expect(tabs.nth(1)).toBeFocused();
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(tabs.first()).toHaveAttribute("aria-selected", "false");
  });

  test("selects a play from the action pad with its shortcut", async ({ page }) => {
    await openGallery(page);
    const rush = section(page, "ActionPad").getByRole("button", { name: "Rush" });
    await expect(rush).toHaveAttribute("aria-pressed", "false");

    await page.locator("body").press("r");

    await expect(rush).toHaveAttribute("aria-pressed", "true");
  });

  test("enters yards with the keyboard", async ({ page }) => {
    await openGallery(page);
    const yards = section(page, "YardsInput").getByRole("textbox", { name: "Yards" });
    await yards.focus();

    await page.keyboard.press("-");
    await page.keyboard.press("1");
    await page.keyboard.press("2");

    await expect(yards).toHaveValue("-12");
  });

  test("selects a player by jersey number with the keyboard", async ({ page }) => {
    await openGallery(page);
    const picker = section(page, "PlayerPicker");
    await picker.getByRole("textbox", { name: "Jersey number" }).focus();

    await page.keyboard.press("8");
    await page.keyboard.press("1");

    await expect(picker.getByRole("button", { name: "#81 Soto WR" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});
