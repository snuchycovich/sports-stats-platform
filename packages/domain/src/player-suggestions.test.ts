import { describe, expect, expectTypeOf, it } from "vitest";
import type { RosterEntry, TeamSide } from "./game-setup";
import type { PlayObservation } from "./play-observation";
import type { PlayerAttribution } from "./player-attribution";
import { suggestPlayers } from "./player-suggestions";
import type { PlayerSuggestion, SuggestionSlot } from "./player-suggestions";

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
};

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const player = (playerId: string): PlayerAttribution => ({ kind: "identified", playerId });
const jersey = (observedJersey: number): PlayerAttribution => ({ kind: "unknown", observedJersey });

const rush = (ballCarrier: PlayerAttribution): Extract<PlayObservation, { outcome: "rush" }> => ({
  family: "rush",
  outcome: "rush",
  period: 1,
  segments: [{ kind: "rush", ballCarrier, yards: 3 }],
});
const kneelDown = (ballCarrier: PlayerAttribution): PlayObservation => ({
  ...rush(ballCarrier),
  marker: "kneelDown",
});
const complete = (passer: PlayerAttribution, receiver: PlayerAttribution): PlayObservation => ({
  family: "pass",
  outcome: "complete",
  period: 1,
  segments: [{ kind: "reception", passer, receiver, yards: 8 }],
});
const incomplete = (
  passer: PlayerAttribution,
  target?: PlayerAttribution,
): Extract<PlayObservation, { outcome: "incomplete" }> => ({
  family: "pass",
  outcome: "incomplete",
  period: 1,
  segments: [{ kind: "incompletion", passer, ...(target === undefined ? {} : { target }) }],
});
const spike = (passer: PlayerAttribution): PlayObservation => ({
  ...incomplete(passer),
  marker: "spike",
});

const home = (observation: PlayObservation) => ({ side: "home" as TeamSide, observation });
const away = (observation: PlayObservation) => ({ side: "away" as TeamSide, observation });

const entry = (
  playerId: string,
  jerseyNumber: number,
  playingPosition?: RosterEntry["playingPosition"],
): RosterEntry => ({
  playerId,
  jerseyNumber,
  ...(playingPosition === undefined ? {} : { playingPosition }),
});

const roster: readonly RosterEntry[] = [
  entry("qb7", 7, "QB"),
  entry("qb12", 12, "QB"),
  entry("rb22", 22, "RB"),
  entry("rb5", 5, "RB"),
  entry("wr81", 81, "WR"),
  entry("wr11", 11, "WR"),
  entry("te88", 88, "TE"),
  entry("ol60", 60, "OL"),
  entry("x40", 40),
];

const withoutPositions = roster.map(({ playerId, jerseyNumber }) => entry(playerId, jerseyNumber));

const ids = (...playerIds: string[]): PlayerSuggestion[] =>
  playerIds.map((playerId) => ({ kind: "identified", playerId }));

type Input = Parameters<typeof suggestPlayers>[0];

const suggest = (input: Partial<Input> & SuggestionSlot) =>
  suggestPlayers(deepFreeze({ roster, side: "home", plays: [], ...input } as Input));

describe("suggestPlayers types", () => {
  it("takes a slot of a play family and returns identified or unresolved players", () => {
    expectTypeOf<SuggestionSlot>().toEqualTypeOf<
      | { readonly family: "rush"; readonly role: "ballCarrier" }
      | { readonly family: "pass"; readonly role: "passer" | "receiver" }
    >();
    expectTypeOf<PlayerSuggestion>().toEqualTypeOf<
      | { readonly kind: "identified"; readonly playerId: string }
      | { readonly kind: "unresolved"; readonly observedJersey: number }
    >();
    expectTypeOf<Input>().toEqualTypeOf<
      SuggestionSlot & {
        readonly roster: readonly RosterEntry[];
        readonly side: TeamSide;
        readonly plays: readonly {
          readonly side: TeamSide;
          readonly observation: PlayObservation;
        }[];
      }
    >();
    expectTypeOf(suggestPlayers).returns.toEqualTypeOf<readonly PlayerSuggestion[]>();
  });

  it("rejects a role from another play family", () => {
    // @ts-expect-error a rush has no receiver
    const slot: SuggestionSlot = { family: "rush", role: "receiver" };
    expectTypeOf(slot).not.toBeNever();
  });
});

describe("suggestPlayers", () => {
  describe("recent use", () => {
    it("puts the most recent players of the slot first, each once", () => {
      expect(
        suggest({
          roster: withoutPositions,
          family: "rush",
          role: "ballCarrier",
          plays: [
            home(rush(player("rb22"))),
            home(rush(player("x40"))),
            home(rush(player("rb22"))),
          ],
        }),
      ).toStrictEqual(ids("rb22", "x40"));
    });

    it("orders by the latest use, not the first", () => {
      expect(
        suggest({
          roster: withoutPositions,
          family: "rush",
          role: "ballCarrier",
          plays: [
            home(rush(player("rb22"))),
            home(rush(player("x40"))),
            home(rush(player("rb5"))),
            home(rush(player("x40"))),
          ],
        }),
      ).toStrictEqual(ids("x40", "rb5", "rb22"));
    });

    it("counts only the segments that fill the slot in a play with several segments", () => {
      const rushThenReception: PlayObservation = {
        family: "rush",
        outcome: "rush",
        period: 1,
        segments: [
          { kind: "rush", ballCarrier: player("rb22"), yards: 2 },
          { kind: "reception", passer: player("rb22"), receiver: player("wr81"), yards: 5 },
        ],
      };
      const rushThenIncompletion: PlayObservation = {
        family: "rush",
        outcome: "rush",
        period: 1,
        segments: [
          { kind: "rush", ballCarrier: player("rb5"), yards: 1 },
          { kind: "incompletion", passer: player("rb5"), target: player("te88") },
        ],
      };
      const receptionThenRush: PlayObservation = {
        family: "pass",
        outcome: "complete",
        period: 1,
        segments: [
          { kind: "reception", passer: player("qb7"), receiver: player("wr81"), yards: 8 },
          { kind: "rush", ballCarrier: player("rb22"), yards: 4 },
        ],
      };

      expect(
        suggest({
          roster: withoutPositions,
          family: "rush",
          role: "ballCarrier",
          plays: [home(rushThenReception), home(rushThenIncompletion)],
        }),
      ).toStrictEqual(ids("rb5", "rb22"));
      expect(
        suggest({
          roster: withoutPositions,
          family: "pass",
          role: "receiver",
          plays: [home(receptionThenRush)],
        }),
      ).toStrictEqual(ids("wr81"));
      expect(
        suggest({
          roster: withoutPositions,
          family: "pass",
          role: "passer",
          plays: [home(receptionThenRush)],
        }),
      ).toStrictEqual(ids("qb7"));
    });

    it("ignores the plays of the other team", () => {
      expect(
        suggest({
          roster: withoutPositions,
          family: "rush",
          role: "ballCarrier",
          plays: [home(rush(player("rb22"))), away(rush(player("rb5")))],
        }),
      ).toStrictEqual(ids("rb22"));
    });

    it("keeps each role apart", () => {
      const plays = [home(complete(player("qb7"), player("wr81"))), home(rush(player("rb22")))];

      expect(
        suggest({ roster: withoutPositions, family: "pass", role: "passer", plays }),
      ).toStrictEqual(ids("qb7"));
      expect(
        suggest({ roster: withoutPositions, family: "pass", role: "receiver", plays }),
      ).toStrictEqual(ids("wr81"));
      expect(
        suggest({ roster: withoutPositions, family: "rush", role: "ballCarrier", plays }),
      ).toStrictEqual(ids("rb22"));
    });

    it("counts the target of an incomplete pass as a receiver", () => {
      expect(
        suggest({
          roster: withoutPositions,
          family: "pass",
          role: "receiver",
          plays: [
            home(complete(player("qb7"), player("wr81"))),
            home(incomplete(player("qb7"), player("te88"))),
            home(incomplete(player("qb7"))),
          ],
        }),
      ).toStrictEqual(ids("te88", "wr81"));
    });

    it("suggests unresolved jersey numbers and skips unknown players without one", () => {
      expect(
        suggest({
          roster: withoutPositions,
          family: "rush",
          role: "ballCarrier",
          plays: [
            home(rush(jersey(33))),
            home(rush({ kind: "unknown" })),
            home(rush(player("rb22"))),
            home(rush(jersey(33))),
          ],
        }),
      ).toStrictEqual([
        { kind: "unresolved", observedJersey: 33 },
        { kind: "identified", playerId: "rb22" },
      ]);
    });

    it("ignores kneel-downs and spikes, which do not show who usually carries or passes", () => {
      expect(
        suggest({
          roster: withoutPositions,
          family: "rush",
          role: "ballCarrier",
          plays: [home(rush(player("rb22"))), home(kneelDown(player("qb7")))],
        }),
      ).toStrictEqual(ids("rb22"));
      expect(
        suggest({
          roster: withoutPositions,
          family: "pass",
          role: "passer",
          plays: [home(incomplete(player("qb7"))), home(spike(player("qb12")))],
        }),
      ).toStrictEqual(ids("qb7"));
    });
  });

  describe("playing positions", () => {
    it.each<{ slot: SuggestionSlot; expected: PlayerSuggestion[] }>([
      {
        slot: { family: "rush", role: "ballCarrier" },
        expected: ids("rb5", "rb22", "qb7", "qb12"),
      },
      { slot: { family: "pass", role: "passer" }, expected: ids("qb7", "qb12") },
      {
        slot: { family: "pass", role: "receiver" },
        expected: ids("wr11", "wr81", "te88", "rb5", "rb22"),
      },
    ])(
      "orders the $slot.role of a $slot.family by position, then jersey number",
      ({ slot, expected }) => {
        expect(suggest({ ...slot })).toStrictEqual(expected);
      },
    );

    it("lists recent players first, then the others by position, without repeats", () => {
      expect(
        suggest({
          family: "pass",
          role: "receiver",
          plays: [
            home(complete(player("qb7"), player("te88"))),
            home(complete(player("qb7"), jersey(33))),
            home(complete(player("qb7"), player("x40"))),
          ],
        }),
      ).toStrictEqual([
        ...ids("x40"),
        { kind: "unresolved", observedJersey: 33 },
        ...ids("te88", "wr11", "wr81", "rb5", "rb22"),
      ]);
    });

    it("relies on recent use only when the roster has no positions", () => {
      expect(
        suggest({ roster: withoutPositions, family: "rush", role: "ballCarrier" }),
      ).toStrictEqual([]);
    });
  });

  describe("purity", () => {
    const input: Input = {
      roster,
      side: "home",
      family: "pass",
      role: "receiver",
      plays: [home(complete(player("qb7"), player("wr81"))), away(rush(jersey(9)))],
    };

    it("leaves its deep-frozen input unchanged", () => {
      const inputCopy = copyOf(input);

      suggestPlayers(deepFreeze(input));

      expect(input).toStrictEqual(inputCopy);
    });

    it("returns identical results for identical inputs", () => {
      expect(suggestPlayers(input)).toStrictEqual(suggestPlayers(copyOf(input)));
    });

    it("does not depend on the order of the roster", () => {
      expect(suggestPlayers({ ...input, roster: [...roster].reverse() })).toStrictEqual(
        suggestPlayers(input),
      );
    });

    it("returns plain data that survives a JSON round trip unchanged", () => {
      const suggestions = suggestPlayers(input);

      expect(JSON.parse(JSON.stringify(suggestions))).toStrictEqual(suggestions);
    });
  });
});
