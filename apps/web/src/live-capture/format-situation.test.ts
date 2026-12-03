import { PROTOTYPE_RULESET } from "@stats/domain";
import type { Down, FieldPosition, Ruleset, Situation } from "@stats/domain";
import { describe, expect, expectTypeOf, it } from "vitest";
import { labels } from "../i18n/labels";
import { formatBallPosition, formatDown, formatDownAndDistance } from "./format-situation";

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
};

const ruleset: Ruleset = deepFreeze({ ...PROTOTYPE_RULESET });

const own25: FieldPosition = deepFreeze({ side: "own", yardLine: 25 });
const opponent10: FieldPosition = deepFreeze({ side: "opponent", yardLine: 10 });
const opponent47: FieldPosition = deepFreeze({ side: "opponent", yardLine: 47 });
const midfield: FieldPosition = deepFreeze({ side: "midfield" });

const firstAndTenOwn25: Situation = deepFreeze({
  possession: "home",
  down: 1,
  ballPosition: own25,
  lineToGain: { kind: "position", position: { side: "own", yardLine: 35 } },
});

const secondAndGoalOpponent10: Situation = deepFreeze({
  possession: "home",
  down: 2,
  ballPosition: opponent10,
  lineToGain: { kind: "goal" },
});

const thirdAndThirteenOpponent47: Situation = deepFreeze({
  possession: "home",
  down: 3,
  ballPosition: opponent47,
  lineToGain: { kind: "position", position: { side: "opponent", yardLine: 34 } },
});

const firstAndTenMidfield: Situation = deepFreeze({
  possession: "away",
  down: 1,
  ballPosition: midfield,
  lineToGain: { kind: "position", position: { side: "opponent", yardLine: 40 } },
});

/** Every string in a nested labels object. */
const stringsOf = (value: unknown): readonly string[] => {
  if (typeof value === "string") {
    return [value];
  }
  if (typeof value === "object" && value !== null) {
    return Object.values(value).flatMap(stringsOf);
  }
  return [];
};

describe("signatures", () => {
  it("reuse the domain types", () => {
    expectTypeOf(formatDown).parameters.toEqualTypeOf<[down: Down]>();
    expectTypeOf(formatDown).returns.toEqualTypeOf<"1st" | "2nd" | "3rd" | "4th">();
    expectTypeOf(formatDownAndDistance).parameters.toEqualTypeOf<
      [situation: Situation, ruleset: Ruleset]
    >();
    expectTypeOf(formatDownAndDistance).returns.toEqualTypeOf<string>();
    expectTypeOf(formatBallPosition).parameters.toEqualTypeOf<
      [position: FieldPosition, offenseName: string, defenseName: string]
    >();
    expectTypeOf(formatBallPosition).returns.toEqualTypeOf<string>();
  });
});

describe("formatDown", () => {
  it.each<{ down: Down; label: string }>([
    { down: 1, label: "1st" },
    { down: 2, label: "2nd" },
    { down: 3, label: "3rd" },
    { down: 4, label: "4th" },
  ])("shows down $down as $label", ({ down, label }) => {
    expect(formatDown(down)).toBe(label);
  });
});

describe("formatDownAndDistance", () => {
  it.each<{ name: string; situation: Situation; label: string }>([
    { name: "1st & 10 at own 25", situation: firstAndTenOwn25, label: "1st & 10" },
    { name: "2nd & goal at opponent 10", situation: secondAndGoalOpponent10, label: "2nd & goal" },
    { name: "3rd & 13 at opponent 47", situation: thirdAndThirteenOpponent47, label: "3rd & 13" },
    { name: "1st & 10 at midfield", situation: firstAndTenMidfield, label: "1st & 10" },
  ])("shows $name", ({ situation, label }) => {
    expect(formatDownAndDistance(situation, ruleset)).toBe(label);
  });
});

describe("formatBallPosition", () => {
  it.each<{ name: string; position: FieldPosition; label: string }>([
    { name: "own 25 with the offense's name", position: own25, label: "Home 25" },
    { name: "opponent 47 with the defense's name", position: opponent47, label: "Away 47" },
    { name: "opponent 10 with the defense's name", position: opponent10, label: "Away 10" },
    { name: "midfield without a team name", position: midfield, label: "Midfield" },
  ])("shows $name", ({ position, label }) => {
    expect(formatBallPosition(position, "Home", "Away")).toBe(label);
  });
});

describe("labels", () => {
  it("hold every word the formatters display, in English", () => {
    expect(stringsOf(labels)).toEqual(
      expect.arrayContaining(["1st", "2nd", "3rd", "4th", "goal", "Midfield"]),
    );
  });
});

describe("purity", () => {
  it("returns the same output for the same frozen input", () => {
    const situations = [
      firstAndTenOwn25,
      secondAndGoalOpponent10,
      thirdAndThirteenOpponent47,
      firstAndTenMidfield,
    ];
    const format = (situation: Situation) => ({
      downAndDistance: formatDownAndDistance(situation, ruleset),
      ballPosition: formatBallPosition(situation.ballPosition, "Home", "Away"),
    });

    const first = situations.map(format);
    const second = situations.map(format);

    expect(second).toStrictEqual(first);
    expect(firstAndTenOwn25.ballPosition).toStrictEqual({ side: "own", yardLine: 25 });
  });
});
