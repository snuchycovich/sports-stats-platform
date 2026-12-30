import type { RosterEntry, TeamSide } from "./game-setup";
import type { PlayObservation } from "./play-observation";
import type { PlayerAttribution } from "./player-attribution";
import type { PlayingPosition } from "./playing-position";

/**
 * The player slot of a play family that capture fills.
 * See docs/technical/domain-model.md, "Playing positions".
 */
export type SuggestionSlot =
  | { readonly family: "rush"; readonly role: "ballCarrier" }
  | { readonly family: "pass"; readonly role: "passer" | "receiver" };

/**
 * A suggested player: a roster player, or a jersey number seen without a known player.
 * See docs/technical/domain-model.md, "Playing positions".
 */
export type PlayerSuggestion =
  | { readonly kind: "identified"; readonly playerId: string }
  | { readonly kind: "unresolved"; readonly observedJersey: number };

type SuggestionInput = SuggestionSlot & {
  readonly roster: readonly RosterEntry[];
  readonly side: TeamSide;
  /** The plays of the game with the team that ran each one, oldest first. */
  readonly plays: readonly {
    readonly side: TeamSide;
    readonly observation: PlayObservation;
  }[];
};

/** Positions that usually fill a slot, most likely first. */
const preferredPositions: Readonly<Record<SuggestionSlot["role"], readonly PlayingPosition[]>> = {
  ballCarrier: ["RB", "QB"],
  passer: ["QB"],
  receiver: ["WR", "TE", "RB"],
};

/** The attributions of a play in the slot; kneel-downs and spikes say nothing about usual use. */
const slotAttributions = (
  observation: PlayObservation,
  slot: SuggestionSlot,
): readonly PlayerAttribution[] => {
  if (observation.family !== slot.family || "marker" in observation) {
    return [];
  }
  return observation.segments.flatMap((segment): readonly PlayerAttribution[] => {
    switch (segment.kind) {
      case "rush":
        return slot.role === "ballCarrier" ? [segment.ballCarrier] : [];
      case "reception":
        if (slot.role === "ballCarrier") {
          return [];
        }
        return [slot.role === "passer" ? segment.passer : segment.receiver];
      case "incompletion":
        if (slot.role === "ballCarrier") {
          return [];
        }
        if (slot.role === "passer") {
          return [segment.passer];
        }
        return segment.target === undefined ? [] : [segment.target];
    }
  });
};

const toSuggestion = (attribution: PlayerAttribution): PlayerSuggestion | undefined => {
  if (attribution.kind === "identified") {
    return { kind: "identified", playerId: attribution.playerId };
  }
  return attribution.observedJersey === undefined
    ? undefined
    : { kind: "unresolved", observedJersey: attribution.observedJersey };
};

const sameSuggestion = (a: PlayerSuggestion, b: PlayerSuggestion): boolean =>
  a.kind === "identified"
    ? b.kind === "identified" && a.playerId === b.playerId
    : b.kind === "unresolved" && a.observedJersey === b.observedJersey;

/**
 * Players to offer for a slot: those the team used most recently in that slot, then the other
 * roster players whose position usually fills it, by position and jersey number. Without
 * positions, only recent use counts. Kneel-downs and spikes are not counted as use.
 * See docs/technical/domain-model.md, "Playing positions".
 */
export const suggestPlayers = (input: SuggestionInput): readonly PlayerSuggestion[] => {
  const recent = input.plays
    .filter(({ side }) => side === input.side)
    .flatMap(({ observation }) => slotAttributions(observation, input))
    .map(toSuggestion)
    .filter((suggestion) => suggestion !== undefined)
    .reverse()
    .filter(
      (suggestion, index, all) =>
        all.findIndex((other) => sameSuggestion(other, suggestion)) === index,
    );

  const positions = preferredPositions[input.role];
  const rank = (entry: RosterEntry): number =>
    entry.playingPosition === undefined ? -1 : positions.indexOf(entry.playingPosition);
  const byPosition = [...input.roster]
    .filter((entry) => rank(entry) >= 0)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        a.jerseyNumber - b.jerseyNumber ||
        (a.playerId < b.playerId ? -1 : Number(a.playerId > b.playerId)),
    )
    .map(({ playerId }): PlayerSuggestion => ({ kind: "identified", playerId }))
    .filter((suggestion) => !recent.some((other) => sameSuggestion(other, suggestion)));

  return [...recent, ...byPosition];
};
