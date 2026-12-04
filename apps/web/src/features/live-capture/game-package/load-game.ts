import { parseGamePackage } from "@stats/contracts";
import type { ContractIssue } from "@stats/contracts";
import { calculateGame, findRuleset } from "@stats/domain";
import type { EngineOutput, GameSetup, Ruleset } from "@stats/domain";

/**
 * Where a device gets the package of a game it prepares. The response says whether the game
 * exists; its payload is untrusted and validated by `loadGame`.
 * See docs/technical/synchronization.md.
 */
export type GamePackageSource = {
  readonly load: (
    gameId: string,
  ) => Promise<{ readonly kind: "found"; readonly data: unknown } | { readonly kind: "not_found" }>;
};

/** Outcome of loading a game for capture. See docs/technical/synchronization.md. */
export type LoadedGame =
  | {
      readonly kind: "ready";
      readonly setup: GameSetup;
      readonly gameRevision: number;
      readonly ruleset: Ruleset;
      readonly output: EngineOutput;
    }
  | { readonly kind: "invalid"; readonly issues: readonly ContractIssue[] }
  | { readonly kind: "not_found" }
  | { readonly kind: "unavailable" };

type Response = Awaited<ReturnType<GamePackageSource["load"]>>;

const loadResponse = async (
  source: GamePackageSource,
  gameId: string,
): Promise<Response | undefined> => {
  try {
    return await source.load(gameId);
  } catch {
    return undefined;
  }
};

const invalid = (path: readonly string[], code: string, message: string): LoadedGame => ({
  kind: "invalid",
  issues: [{ path, code, message }],
});

/**
 * Loads, validates, and calculates a game before any play is captured, under the ruleset its
 * setup names. It never throws: a failing source is `unavailable`, and a package that is
 * malformed, for another game, or for an unknown ruleset is `invalid`.
 */
export const loadGame = async (source: GamePackageSource, gameId: string): Promise<LoadedGame> => {
  const response = await loadResponse(source, gameId);
  if (response === undefined) {
    return { kind: "unavailable" };
  }
  if (response.kind === "not_found") {
    return { kind: "not_found" };
  }
  const parsed = parseGamePackage(response.data);
  if (!parsed.ok) {
    return { kind: "invalid", issues: parsed.issues };
  }
  const { setup, gameRevision } = parsed.value;
  if (setup.gameId !== gameId) {
    return invalid(
      ["setup", "gameId"],
      "game_mismatch",
      `The package is for game "${setup.gameId}", not "${gameId}".`,
    );
  }
  const ruleset = findRuleset(setup.versions.ruleset);
  if (ruleset === undefined) {
    return invalid(
      ["setup", "versions", "ruleset"],
      "unsupported_ruleset",
      `The ruleset "${setup.versions.ruleset}" is not supported.`,
    );
  }
  return {
    kind: "ready",
    setup,
    gameRevision,
    ruleset,
    output: calculateGame({ setup, plays: [] }, ruleset),
  };
};

export { SEED_GAME_ID, createSeedGamePackageSource } from "./seed-game-package-source";
