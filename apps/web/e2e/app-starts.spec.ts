import { expect, test } from "@playwright/test";
import { serveGamePackages } from "./game-packages";

// Game packages come from the API over HTTP; tests answer those requests as the API would.
test.beforeEach(async ({ context }) => {
  await serveGamePackages(context);
});

// Tailwind's font-weight utilities and the weight each one sets.
const FONT_WEIGHTS: Readonly<Record<string, string>> = {
  "font-thin": "100",
  "font-extralight": "200",
  "font-light": "300",
  "font-normal": "400",
  "font-medium": "500",
  "font-semibold": "600",
  "font-bold": "700",
  "font-extrabold": "800",
  "font-black": "900",
};

test.describe("the production build", () => {
  test("shows the Live capture shell at /", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
  });

  test("styles the heading with a Tailwind font-weight utility from the built CSS", async ({
    page,
  }) => {
    await page.goto("/");
    const heading = page.getByRole("heading", { level: 1, name: "Live capture" });
    await expect(heading).toBeVisible();

    const classes = (await heading.getAttribute("class"))?.split(/\s+/) ?? [];
    const utility = classes.find((name) => name in FONT_WEIGHTS);
    expect(utility, `a font-weight utility among: ${classes.join(" ")}`).toBeDefined();
    const className = utility ?? "";

    const fontWeight = await heading.evaluate((element) => getComputedStyle(element).fontWeight);
    expect(fontWeight).toBe(FONT_WEIGHTS[className]);

    // The weight must come from the utility rule in a loaded stylesheet, not from browser defaults.
    const ruleExists = await page.evaluate((selector) => {
      const hasRule = (rules: CSSRuleList): boolean =>
        Array.from(rules).some(
          (rule) =>
            (rule instanceof CSSStyleRule && rule.selectorText === selector) ||
            ("cssRules" in rule && rule.cssRules instanceof CSSRuleList && hasRule(rule.cssRules)),
        );
      return Array.from(document.styleSheets).some((sheet) => hasRule(sheet.cssRules));
    }, `.${className}`);
    expect(ruleExists).toBe(true);
  });

  test("logs no console errors while loading", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") {
        errors.push(message.text());
      }
    });
    page.on("pageerror", (error) => errors.push(error.message));

    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();

    expect(errors).toStrictEqual([]);
  });
});
