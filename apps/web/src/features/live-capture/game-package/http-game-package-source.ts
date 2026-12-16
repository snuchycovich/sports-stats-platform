import type { GamePackageSource } from "./load-game";

/**
 * Loads game packages from the API: `GET {apiBaseUrl}/games/:gameId/package`. A `404` means
 * the game is not prepared on the server; a transport failure or any other status is thrown, so
 * `loadGame` reports the game as unavailable. The payload stays untrusted until `loadGame`
 * validates it.
 * See docs/adr/ADR-007-resource-oriented-play-api.md, decision 1.
 */
export const createHttpGamePackageSource = (apiBaseUrl: string): GamePackageSource => ({
  load: async (gameId) => {
    const response = await fetch(
      `${apiBaseUrl.replace(/\/+$/, "")}/games/${encodeURIComponent(gameId)}/package`,
      { headers: { accept: "application/json" } },
    );
    if (response.status === 404) {
      return { kind: "not_found" };
    }
    if (!response.ok) {
      throw new Error(`The game package request answered ${response.status}.`);
    }
    return { kind: "found", data: await response.json() };
  },
});
