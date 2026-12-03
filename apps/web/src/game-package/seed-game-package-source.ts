import type { GamePackageSource } from "./load-game";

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
    if (gameId !== referenceGameSetup.gameId) {
      return { kind: "not_found" };
    }
    const data: unknown = JSON.parse(
      JSON.stringify({ setup: referenceGameSetup, gameRevision: 1 }),
    );
    return { kind: "found", data };
  },
});
