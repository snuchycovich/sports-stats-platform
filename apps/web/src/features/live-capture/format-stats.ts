import type {
  EngineOutput,
  GameSetup,
  PlayRevision,
  PassingLine,
  PlayerAttribution,
  ReceivingLine,
  RushingLine,
  StatSubject,
  TeamSide,
} from "@stats/domain";
import { rushLabels, statsLabels } from "./labels";

export const formatRushing = ({ attempts, yards }: RushingLine): string =>
  `${attempts} for ${yards}`;

export const formatPassing = ({ completions, attempts, yards }: PassingLine): string =>
  `${completions}/${attempts}, ${yards}`;

export const formatReceiving = ({ receptions, yards }: ReceivingLine): string =>
  `${receptions} for ${yards}`;

/** A roster player's label, or the stable ID when the roster does not know the player. */
const playerName = (setup: GameSetup, side: TeamSide | undefined, playerId: string): string => {
  const rosters =
    side === undefined ? [setup.rosters.home, setup.rosters.away] : [setup.rosters[side]];
  const entry = rosters.flatMap((roster) => roster.entries).find((e) => e.playerId === playerId);
  return entry === undefined ? playerId : rushLabels.player(entry.jerseyNumber, entry.displayName);
};

export const attributionName = (
  setup: GameSetup,
  side: TeamSide | undefined,
  attribution: PlayerAttribution,
): string => {
  if (attribution.kind === "identified") {
    return playerName(setup, side, attribution.playerId);
  }
  return attribution.observedJersey === undefined
    ? statsLabels.unknownPlayer
    : `#${attribution.observedJersey}`;
};

/** The label of a statistical line; Team and unresolved lines are never mixed with players. */
export const subjectName = (setup: GameSetup, side: TeamSide, subject: StatSubject): string => {
  switch (subject.kind) {
    case "player":
      return playerName(setup, side, subject.playerId);
    case "team":
      return statsLabels.teamLine;
    case "unresolved":
      return statsLabels.unresolvedLine(subject.observedJersey);
  }
};

/** The team that ran a play: its recorded possession, else the one the engine calculated. */
export const playSide = (play: PlayRevision, output: EngineOutput): TeamSide | undefined =>
  play.observation.observedContext?.possession ??
  output.plays.find((result) => result.playId === play.playId)?.before?.possession;
