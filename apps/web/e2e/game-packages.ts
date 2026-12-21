import type { BrowserContext } from "@playwright/test";
import { referenceGameSetup } from "@stats/test-fixtures";

export const REFERENCE_GAME_ID = referenceGameSetup.gameId;

const PACKAGE_PATH = /\/games\/([^/]+)\/package$/;

/**
 * Answers `GET /games/:gameId/package` as the API does: the reference game's package, and the
 * API's structured 404 for any other game. Requests made while the context is offline still fail.
 */
export const serveGamePackages = async (context: BrowserContext): Promise<void> => {
  await context.route(
    (url) => PACKAGE_PATH.test(url.pathname),
    async (route) => {
      // Route handlers run even when the context is offline; a real network would not answer.
      const offline = await route
        .request()
        .frame()
        .evaluate(() => !navigator.onLine)
        .catch(() => false);
      if (offline) {
        await route.abort("internetdisconnected");
        return;
      }
      const gameId = decodeURIComponent(
        PACKAGE_PATH.exec(new URL(route.request().url()).pathname)?.[1] ?? "",
      );
      await (gameId === REFERENCE_GAME_ID
        ? route.fulfill({ json: { setup: referenceGameSetup, gameRevision: 1 } })
        : route.fulfill({
            status: 404,
            json: { error: { code: "not_found", message: "The game is not prepared." } },
          }));
    },
  );
};
