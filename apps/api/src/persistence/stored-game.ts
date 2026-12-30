import { parseGamePackage } from "@stats/contracts";
import type { GamePackage } from "@stats/contracts";
import type { TeamSide } from "@stats/domain";

/** A row of `games`, whatever the access library. */
type StoredGameRow = {
  readonly gameId: string;
  readonly revision: number;
  readonly homeTeamId: string | null;
  readonly awayTeamId: string | null;
  readonly startingPossession: string | null;
  readonly startingBallSide: string | null;
  readonly startingBallYardLine: number | null;
  readonly rulesetVersion: string | null;
  readonly statisticalPolicyVersion: string | null;
};

type StoredTeamRow = { readonly teamId: string; readonly name: string };

type StoredRosterRow = {
  readonly teamId: string;
  readonly playerId: string;
  readonly position: number;
  readonly jerseyNumber: number;
  readonly displayName: string | null;
  readonly playingPosition: string | null;
};

/** The relational setup columns of a prepared game. */
type StoredSetup = {
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly startingPossession: string;
  readonly startingBallSide: string;
  readonly startingBallYardLine: number | null;
  readonly rulesetVersion: string;
  readonly statisticalPolicyVersion: string;
};

/** The setup of a game row, or `undefined` for a game created without one. */
export const storedSetupOf = (game: StoredGameRow): StoredSetup | undefined => {
  const {
    homeTeamId,
    awayTeamId,
    startingPossession,
    startingBallSide,
    startingBallYardLine,
    rulesetVersion,
    statisticalPolicyVersion,
  } = game;
  if (
    homeTeamId === null ||
    awayTeamId === null ||
    startingPossession === null ||
    startingBallSide === null ||
    rulesetVersion === null ||
    statisticalPolicyVersion === null
  ) {
    return undefined;
  }
  return {
    homeTeamId,
    awayTeamId,
    startingPossession,
    startingBallSide,
    startingBallYardLine,
    rulesetVersion,
    statisticalPolicyVersion,
  };
};

/** The relational columns of a game's setup. */
export const setupColumnsOf = ({ setup }: GamePackage): StoredSetup => {
  const { ballPosition } = setup.startingContext;
  return {
    homeTeamId: setup.home.id,
    awayTeamId: setup.away.id,
    startingPossession: setup.startingContext.possession,
    startingBallSide: ballPosition.side,
    startingBallYardLine: ballPosition.side === "midfield" ? null : ballPosition.yardLine,
    rulesetVersion: setup.versions.ruleset,
    statisticalPolicyVersion: setup.versions.statisticalPolicy,
  };
};

/** One roster row per player, keeping each team's roster order. */
export const rosterRowsOf = ({ setup }: GamePackage) =>
  (["home", "away"] as const satisfies readonly TeamSide[]).flatMap((side) =>
    setup.rosters[side].entries.map((entry, position) => ({
      gameId: setup.gameId,
      teamId: setup.rosters[side].teamId,
      playerId: entry.playerId,
      position,
      jerseyNumber: entry.jerseyNumber,
      displayName: entry.displayName ?? null,
      playingPosition: entry.playingPosition ?? null,
    })),
  );

/** Unchecked on purpose: the package is validated as a whole. */
const ballPositionOf = (side: string, yardLine: number | null): unknown =>
  side === "midfield" ? { side } : { side, yardLine };

/**
 * Stored rows are external data: the package they form is validated with the shared contracts
 * when read. A missing team or an inconsistent row is a storage fault and throws.
 */
export const parseStoredGame = (
  game: StoredGameRow,
  setup: StoredSetup,
  teams: readonly StoredTeamRow[],
  roster: readonly StoredRosterRow[],
): GamePackage => {
  const team = (teamId: string) => {
    const found = teams.find((candidate) => candidate.teamId === teamId);
    return found === undefined ? undefined : { id: found.teamId, name: found.name };
  };
  const rosterOf = (teamId: string) => ({
    teamId,
    entries: [...roster]
      .filter((entry) => entry.teamId === teamId)
      .sort((a, b) => a.position - b.position)
      .map(({ playerId, jerseyNumber, displayName, playingPosition }) => ({
        playerId,
        jerseyNumber,
        ...(displayName === null ? {} : { displayName }),
        ...(playingPosition === null ? {} : { playingPosition }),
      })),
  });
  const parsed = parseGamePackage({
    setup: {
      gameId: game.gameId,
      home: team(setup.homeTeamId),
      away: team(setup.awayTeamId),
      rosters: { home: rosterOf(setup.homeTeamId), away: rosterOf(setup.awayTeamId) },
      startingContext: {
        possession: setup.startingPossession,
        ballPosition: ballPositionOf(setup.startingBallSide, setup.startingBallYardLine),
      },
      versions: {
        ruleset: setup.rulesetVersion,
        statisticalPolicy: setup.statisticalPolicyVersion,
      },
    },
    gameRevision: game.revision,
  });
  if (!parsed.ok) {
    throw new Error(`Stored game ${game.gameId} is invalid: ${JSON.stringify(parsed.issues)}`);
  }
  return parsed.value;
};
