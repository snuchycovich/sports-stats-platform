import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { serveGamePackages } from "./game-packages";

test.beforeEach(async ({ context }) => {
  await serveGamePackages(context);
});

type Pair = readonly [foreground: string, background: string];

const TEXT_PAIRS: readonly Pair[] = [
  ["ink", "canvas"],
  ["ink", "surface"],
  ["muted", "canvas"],
  ["muted", "surface"],
  ["action", "canvas"],
  ["action", "surface"],
  ["on-action", "action"],
  ["on-ink", "ink"],
  ["possession", "canvas"],
  ["provisional", "canvas"],
  ["success", "canvas"],
  ["attention", "canvas"],
  ["error", "canvas"],
  ["neutral", "canvas"],
  ["on-success-soft", "success-soft"],
  ["on-attention-soft", "attention-soft"],
  ["on-error-soft", "error-soft"],
  ["on-neutral-soft", "neutral-soft"],
];

const CONTROL_PAIRS: readonly Pair[] = [
  ["control", "canvas"],
  ["control", "surface"],
];

/** The WCAG contrast ratio of each pair, as painted; NaN when a token is not in the built CSS. */
const contrastRatios = (page: Page, pairs: readonly Pair[]) =>
  page.evaluate((tokenPairs) => {
    const styles = getComputedStyle(document.documentElement);
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const luminance = (token: string): number => {
      const value = styles.getPropertyValue(`--color-${token}`).trim();
      if (context === null || !CSS.supports("color", value)) {
        return Number.NaN;
      }
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0] = Array.from(
        context.getImageData(0, 0, 1, 1).data,
        (channel) => {
          const ratio = channel / 255;
          return ratio <= 0.04045 ? ratio / 12.92 : ((ratio + 0.055) / 1.055) ** 2.4;
        },
      );
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    return tokenPairs.map(([foreground, background]) => {
      const first = luminance(foreground);
      const second = luminance(background);
      return {
        pair: `${foreground} on ${background}`,
        ratio: (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05),
      };
    });
  }, pairs);

for (const { mode, text, control } of [
  { mode: "standard", text: 4.5, control: 3 },
  { mode: "high", text: 7, control: 4.5 },
] as const) {
  test(`design tokens meet the ${mode} contrast targets`, async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
    await page.evaluate((contrast) => {
      document.documentElement.dataset["contrast"] = contrast;
    }, mode);

    for (const { pair, ratio } of await contrastRatios(page, TEXT_PAIRS)) {
      expect.soft(ratio, pair).toBeGreaterThanOrEqual(text);
    }
    for (const { pair, ratio } of await contrastRatios(page, CONTROL_PAIRS)) {
      expect.soft(ratio, pair).toBeGreaterThanOrEqual(control);
    }
  });
}
