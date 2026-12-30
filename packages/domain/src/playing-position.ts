/**
 * A playing position of a roster entry, by its abbreviation. It is an optional capture hint and
 * never changes attribution or statistics.
 * See docs/technical/domain-model.md, "Playing positions".
 */
export type PlayingPosition = "QB" | "RB" | "WR" | "TE" | "OL";

/** The supported playing positions, in display order. */
export const playingPositions: readonly PlayingPosition[] = ["QB", "RB", "WR", "TE", "OL"];

const names: Readonly<Record<PlayingPosition, string>> = {
  QB: "Quarterback",
  RB: "Running back",
  WR: "Wide receiver",
  TE: "Tight end",
  OL: "Offensive line",
};

/** The full name of a playing position. */
export const playingPositionName = (position: PlayingPosition): string => names[position];
