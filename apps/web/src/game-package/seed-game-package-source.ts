import type { GamePackageSource } from "./load-game";

/**
 * ID of the game the seed source serves, known without loading the fixture chunk; it equals the
 * reference fixture's `gameId`. Removed with this file in ISSUE-027.
 */
export const SEED_GAME_ID = "ref-game";

/**
 * Serves the reference game at revision 1, as plain JSON data, until the game package endpoint
 * exists. This file is the only production code allowed to use `@stats/test-fixtures` (enforced
 * by `no-restricted-imports` in `.oxlintrc.json`); the fixture is loaded with a dynamic import so
 * it lands in a separate chunk. Replaced by the HTTP source in ISSUE-027, which deletes this file
 * and the `@stats/test-fixtures` dependency of `@stats/web`.
 */
export const createSeedGamePackageSource = (): GamePackageSource => ({
  load: async (gameId) => {
    const { referenceGameSetup } = await import("@stats/test-fixtures");
    if (gameId !== SEED_GAME_ID) {
      return { kind: "not_found" };
    }
    const data: unknown = JSON.parse(
      JSON.stringify({ setup: referenceGameSetup, gameRevision: 1 }),
    );
    return { kind: "found", data };
  },
});
