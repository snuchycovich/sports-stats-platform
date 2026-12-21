import { expect, test } from "@playwright/test";
import type { BrowserContext, Page } from "@playwright/test";
import { parseGameSnapshot } from "@stats/contracts";
import { referenceGameSetup } from "@stats/test-fixtures";

const profiles = [
  { name: "phone", width: 375, height: 812, gameId: "ref-game-vertical-slice-phone" },
  { name: "tablet", width: 768, height: 1024, gameId: "ref-game-vertical-slice-tablet" },
  { name: "desktop", width: 1280, height: 800, gameId: "ref-game-vertical-slice" },
] as const;

const projectionInBrowser = (page: Page, gameId: string) =>
  page.evaluate(
    async ({ url, id }) => {
      const { readBrowserProjection }: typeof import("./read-browser-projection") = await import(
        url
      );
      return readBrowserProjection(id);
    },
    { url: "/e2e-projection.js", id: gameId },
  );

const verifyVerticalSlice = async ({
  page,
  context,
  gameId,
}: {
  readonly page: Page;
  readonly context: BrowserContext;
  readonly gameId: string;
}): Promise<void> => {
  const capturePath = `/games/${gameId}/capture`;
  const packagePath = `/api/games/${gameId}/package`;
  const packageResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === packagePath && response.request().method() === "GET",
  );
  await page.goto(capturePath);

  const response = await packageResponse;
  expect(response.status(), "the API should serve the prepared reference game").toBe(200);
  expect(await response.json()).toStrictEqual({
    setup: { ...referenceGameSetup, gameId },
    gameRevision: 1,
  });
  const rush = page.getByRole("button", { name: "Rush", exact: true });
  await expect(rush).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), {
      timeout: 10_000,
    })
    .toBe(true);

  await context.setOffline(true);
  await page.reload();

  await expect(page.getByText("Offline", { exact: true })).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Teams", exact: true })
      .getByText("Reference Home", { exact: true }),
  ).toBeVisible();
  await expect(rush).toBeVisible();

  await test.step("capture a rush and a pass offline, then reload", async () => {
    const plays = page.getByRole("list", { name: "Recent plays" });
    const save = page.getByRole("button", { name: "Save play", exact: true });

    await rush.click();
    await page.getByLabel("Unresolved jersey number", { exact: true }).fill("33");
    await page.getByLabel("Rushing yards", { exact: true }).fill("4");
    await save.click();
    await expect(plays.getByRole("listitem")).toHaveCount(1);

    await page.getByRole("button", { name: "Pass", exact: true }).click();
    await page.getByLabel("Passer", { exact: true }).selectOption({ label: "#7 Home quarterback" });
    await page
      .getByLabel("Receiver", { exact: true })
      .selectOption({ label: "#81 Home receiver 81" });
    await page.getByLabel("Passing yards", { exact: true }).fill("12");
    await save.click();
    await expect(plays.getByRole("listitem")).toHaveCount(2);

    await page.reload();

    await expect(page.getByText("Offline", { exact: true })).toBeVisible();
    await expect(page.getByRole("status")).toContainText("Provisional");
    await expect(plays.getByRole("listitem")).toHaveCount(2);
    const rushingPlay = plays.getByRole("listitem").filter({ hasText: "Rush" });
    await expect(rushingPlay).toContainText("Rush · #33 · 4 yards");
    await expect(rushingPlay).toContainText("Unresolved player");
    await expect(plays.getByRole("listitem").filter({ hasText: "Pass complete" })).toContainText(
      "12 yards",
    );
    await expect(plays.getByText("Local", { exact: true })).toHaveCount(2);
  });

  await test.step("confirm the uncertainty summary and keep capture closed offline", async () => {
    await page.getByRole("button", { name: "End capture", exact: true }).click();
    const summary = page.getByRole("dialog", { name: "Closing summary" });
    await expect(summary.getByText("2 uncertain plays", { exact: true })).toBeVisible();
    await expect(
      summary.getByRole("list", { name: "Uncertain plays by reason" }).getByRole("listitem"),
    ).toHaveText(["Unresolved player: 1", "Pending delivery: 2"]);

    await summary.getByRole("button", { name: "Confirm end of capture", exact: true }).click();
    await expect(page.getByText("Capture closed", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("Capture closed", { exact: true })).toBeVisible();
    await expect(rush).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Pass", exact: true })).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText("Provisional");
  });

  await test.step("correct the closed game and keep both revisions after an offline reload", async () => {
    const openReview = page.getByRole("button", { name: "Review play 1", exact: true });
    const review = page.getByRole("region", { name: "Review play 1", exact: true });
    const reason = "Verified runner and yardage";
    await openReview.click();
    await expect(review.getByLabel("Unresolved jersey number", { exact: true })).toHaveValue("33");
    await review.getByLabel("Ball carrier", { exact: true }).selectOption({
      label: "#22 Home running back",
    });
    await review.getByLabel("Rushing yards", { exact: true }).fill("6");
    await review.getByLabel("Correction reason", { exact: true }).fill(reason);
    await review.getByRole("button", { name: "Save correction", exact: true }).click();

    const revisionHistory = review.getByRole("list", { name: "Revision history" });
    const expectedHistory = [
      "Revision 1 · Rush · #33 · 4 yards",
      `Revision 2 · Rush · #22 Home running back · 6 yards · ${reason}`,
    ];
    await expect(revisionHistory.getByRole("listitem")).toHaveText(expectedHistory);

    await page.reload();

    await expect(page.getByText("Offline", { exact: true })).toBeVisible();
    await expect(page.getByText("Capture closed", { exact: true })).toBeVisible();
    await openReview.click();
    await expect(revisionHistory.getByRole("listitem")).toHaveText(expectedHistory);
    await expect(
      page.getByRole("list", { name: "Recent plays" }).getByRole("listitem"),
    ).toHaveCount(2);
  });

  const offlineProjection = await projectionInBrowser(page, gameId);

  await test.step("retry an upload whose response was lost after the server committed it", async () => {
    const gameApi = `/api/games/${gameId}`;
    const playsPath = `${gameApi}/plays`;
    const snapshotPath = `${gameApi}/snapshot`;
    const beforeSync = page.waitForResponse(
      (response) => new URL(response.url()).pathname === snapshotPath,
    );
    const failedUpload = page.waitForEvent(
      "requestfailed",
      (request) => new URL(request.url()).pathname === playsPath && request.method() === "POST",
    );
    const attempts: {
      readonly method: string;
      readonly path: string;
      readonly key: string | undefined;
      readonly expectedGameRevision: string | undefined;
      readonly body: string | null;
    }[] = [];
    let droppedRevision: string | undefined;
    await context.route(
      (url) => url.pathname === playsPath || url.pathname.startsWith(`${playsPath}/`),
      async (route) => {
        const request = route.request();
        const headers = request.headers();
        attempts.push({
          method: request.method(),
          path: new URL(request.url()).pathname,
          key: headers["idempotency-key"],
          expectedGameRevision: headers["x-expected-game-revision"],
          body: request.postData(),
        });
        if (attempts.length === 2) {
          // Drop the pass response: the earlier rush already has a newer correction in the outbox.
          const committed = await route.fetch();
          droppedRevision = committed.headers()["x-game-revision"];
          await route.abort("connectionreset");
        } else {
          await route.continue();
        }
      },
    );

    await context.setOffline(false);
    await expect(page.getByText("Online", { exact: true })).toBeVisible();
    const initial = await beforeSync;
    expect(initial.ok()).toBe(true);
    const baseline = await initial.json();
    expect(baseline).toMatchObject({ gameRevision: 1, plays: [] });
    await failedUpload;

    const recent = page.getByRole("list", { name: "Recent plays" });
    await expect(recent.getByText("Pending", { exact: true })).toHaveCount(1);
    expect(droppedRevision).toBe("3");
    const committed = await page.request.get(snapshotPath);
    expect(committed.ok()).toBe(true);
    expect(await committed.json()).toMatchObject({
      gameRevision: 3,
      plays: [
        { playId: `${gameId}-play-1`, revision: 1 },
        { playId: `${gameId}-play-2`, revision: 1 },
      ],
    });
    expect(attempts).toHaveLength(2);

    await page.getByRole("button", { name: "Retry sync", exact: true }).click();
    await expect(recent.getByText("Synced", { exact: true })).toHaveCount(2);
    expect(attempts.map(({ method }) => method)).toStrictEqual(["POST", "POST", "POST", "PUT"]);
    expect(attempts[2]).toStrictEqual(attempts[1]);
    expect(attempts.map(({ key }) => key)).toEqual(Array(4).fill(expect.stringMatching(/.+/)));
    expect(new Set(attempts.map(({ key }) => key)).size).toBe(3);

    const changes = await page.request.get(`${gameApi}/changes`, {
      params: { after: baseline.cursor },
    });
    expect(changes.ok()).toBe(true);
    expect(await changes.json()).toMatchObject({
      gameRevision: 4,
      changes: [
        { gameRevision: 2, play: { playId: `${gameId}-play-1`, revision: 1 } },
        { gameRevision: 3, play: { playId: `${gameId}-play-2`, revision: 1 } },
        { gameRevision: 4, play: { playId: `${gameId}-play-1`, revision: 2 } },
      ],
    });
  });
  await test.step("compare the offline browser projection with the authoritative snapshot", async () => {
    const response = await page.request.get(`/api/games/${gameId}/snapshot`);
    expect(response.ok()).toBe(true);
    const snapshot = parseGameSnapshot(await response.json());
    if (!snapshot.ok) {
      throw new Error(`Invalid authoritative snapshot: ${JSON.stringify(snapshot.issues)}`);
    }
    expect(snapshot.value.gameRevision).toBe(4);
    expect(snapshot.value.projection).toStrictEqual(offlineProjection);
  });
};

for (const { name, width, height, gameId } of profiles) {
  test.describe(`${name} (${width}×${height})`, () => {
    test.use({ viewport: { width, height } });
    test("matches the authoritative projection after offline capture, review, and retry", async ({
      page,
      context,
    }) => verifyVerticalSlice({ page, context, gameId }));
  });
}
