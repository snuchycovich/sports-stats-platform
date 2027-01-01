import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { serveGamePackages } from "./game-packages";

// Game packages come from the API over HTTP; tests answer those requests as the API would.
test.beforeEach(async ({ context }) => {
  await serveGamePackages(context);
});

type ManifestIcon = {
  readonly src: string;
  readonly sizes?: string;
  readonly type?: string;
  readonly purpose?: string;
};

type Manifest = Readonly<Record<string, unknown>> & { readonly icons?: readonly ManifestIcon[] };

/** Resolves the manifest URL linked from the loaded document. */
const manifestUrlOf = async (page: Page): Promise<string> => {
  const link = page.locator('link[rel="manifest"]');
  await expect(link, "index.html should link a web app manifest").toHaveCount(1);
  return link.evaluate((element) => (element as HTMLLinkElement).href);
};

const readManifest = async (page: Page): Promise<{ url: string; manifest: Manifest }> => {
  const url = await manifestUrlOf(page);
  const response = await page.request.get(url);
  expect(response.status()).toBe(200);
  return { url, manifest: (await response.json()) as Manifest };
};

test.describe("the web app manifest", () => {
  test("declares how the application is installed and locks no orientation", async ({ page }) => {
    await page.goto("/");
    const { manifest } = await readManifest(page);

    expect(manifest["name"]).toEqual(expect.any(String));
    expect(manifest["name"]).not.toBe("");
    expect(manifest["short_name"]).toEqual(expect.any(String));
    expect(manifest["short_name"]).not.toBe("");
    expect(manifest["start_url"]).toBe("/");
    expect(manifest["scope"]).toBe("/");
    expect(manifest["display"]).toBe("standalone");
    expect(manifest["theme_color"]).toEqual(expect.any(String));
    expect(manifest["background_color"]).toEqual(expect.any(String));
    // Phone portrait and tablet landscape must both remain available.
    expect(manifest).not.toHaveProperty("orientation");
  });

  test("lists PNG icons, including a maskable one, served at their declared sizes", async ({
    page,
  }) => {
    await page.goto("/");
    const { url, manifest } = await readManifest(page);
    const icons = manifest.icons ?? [];

    const sizes = icons.map((icon) => icon.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
    expect(icons.some((icon) => icon.purpose?.split(/\s+/).includes("maskable"))).toBe(true);

    for (const icon of icons) {
      const iconUrl = new URL(icon.src, url).href;
      const response = await page.request.get(iconUrl);
      expect(response.status(), iconUrl).toBe(200);
      expect(response.headers()["content-type"], iconUrl).toBe("image/png");

      const decoded = await page.evaluate(async (source) => {
        const bitmap = await createImageBitmap(await (await fetch(source)).blob());
        return `${bitmap.width}x${bitmap.height}`;
      }, iconUrl);
      expect(decoded, iconUrl).toBe(icon.sizes);
    }
  });

  // Chromium now reports no installability errors even without a manifest, so this checks that
  // the browser itself finds and parses the linked manifest without errors.
  test("is found and parsed by Chromium without errors", async ({ page, context }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();

    const session = await context.newCDPSession(page);
    const { url, errors } = await session.send("Page.getAppManifest");

    expect(url, "Chromium should find a linked manifest").not.toBe("");
    expect(errors).toStrictEqual([]);
  });
});

const CONTROLLED_TIMEOUT_MS = 10_000;

const expectControlledByServiceWorker = async (page: Page): Promise<void> => {
  await expect
    .poll(
      () =>
        page.evaluate(
          () => "serviceWorker" in navigator && navigator.serviceWorker.controller !== null,
        ),
      {
        message: "the page should be controlled by a service worker",
        timeout: CONTROLLED_TIMEOUT_MS,
      },
    )
    .toBe(true);
};

/** Fetches a URL from the page, bypassing the HTTP cache so only the service worker can answer. */
const offlineStatusOf = (page: Page, url: string): Promise<number> =>
  page.evaluate(
    (source) =>
      fetch(source, { cache: "no-store" }).then(
        (response) => response.status,
        () => 0,
      ),
    url,
  );

test.describe("the installed application offline", () => {
  test("serves the manifest and its icons and starts from the start URL", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
    const { url, manifest } = await readManifest(page);
    const iconUrls = (manifest.icons ?? []).map((icon) => new URL(icon.src, url).href);
    const startUrl = new URL(String(manifest["start_url"]), url).href;
    await expectControlledByServiceWorker(page);

    await context.setOffline(true);

    for (const resource of [url, ...iconUrls]) {
      expect(await offlineStatusOf(page, resource), resource).toBe(200);
    }
    await page.goto(startUrl);
    await expect(page.getByRole("heading", { level: 1, name: "Live capture" })).toBeVisible();
  });
});
