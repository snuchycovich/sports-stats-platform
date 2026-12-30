import { describe, expect, expectTypeOf, it } from "vitest";
import type { RosterEntry } from "./game-setup";
import { playingPositionName, playingPositions } from "./playing-position";
import type { PlayingPosition } from "./playing-position";

const accept = <T>(value: T): T => value;

describe("playingPositions", () => {
  it("lists the supported offensive positions by their abbreviations", () => {
    expect(playingPositions).toStrictEqual(["QB", "RB", "WR", "TE", "OL"]);
  });

  it("is the source of the PlayingPosition type", () => {
    expectTypeOf<PlayingPosition>().toEqualTypeOf<"QB" | "RB" | "WR" | "TE" | "OL">();
    expectTypeOf(playingPositions).toEqualTypeOf<readonly PlayingPosition[]>();
  });
});

describe("playingPositionName", () => {
  it.each<{ position: PlayingPosition; name: string }>([
    { position: "QB", name: "Quarterback" },
    { position: "RB", name: "Running back" },
    { position: "WR", name: "Wide receiver" },
    { position: "TE", name: "Tight end" },
    { position: "OL", name: "Offensive line" },
  ])("names $position as $name", ({ position, name }) => {
    expect(playingPositionName(position)).toBe(name);
  });

  it("has a name for every supported position", () => {
    for (const position of playingPositions) {
      expect(playingPositionName(position)).not.toBe("");
    }
  });

  it("accepts only a supported position", () => {
    // @ts-expect-error -- defensive positions are not supported yet.
    playingPositionName("CB");
  });
});

describe("RosterEntry playing position", () => {
  it("is optional", () => {
    accept<RosterEntry>({ playerId: "player-7", jerseyNumber: 7 });
    accept<RosterEntry>({ playerId: "player-7", jerseyNumber: 7, playingPosition: "QB" });
    expectTypeOf<RosterEntry["playingPosition"]>().toEqualTypeOf<PlayingPosition | undefined>();
  });

  it("rejects an unknown position and an explicit undefined", () => {
    // @ts-expect-error -- an unknown position is not a PlayingPosition.
    accept<RosterEntry>({ playerId: "player-7", jerseyNumber: 7, playingPosition: "CB" });
    // @ts-expect-error -- exactOptionalPropertyTypes: omit the key instead.
    accept<RosterEntry>({ playerId: "player-7", jerseyNumber: 7, playingPosition: undefined });
  });
});
