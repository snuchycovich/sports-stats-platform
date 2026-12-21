import { PROTOTYPE_RULESET, PROTOTYPE_VERSIONS, calculateGame } from "@stats/domain";
import type { GameSetup, PlayRevision } from "@stats/domain";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { ContractResult } from "./contract-result";
import { parseGameSnapshot } from "./game-snapshot";
import type { GameSnapshot } from "./game-snapshot";

type Path = readonly (string | number)[];

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
};

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const parse = (input: unknown) => parseGameSnapshot(deepFreeze(input));

const issueAt = (code: string, ...path: Path) => ({
  path,
  code,
  message: expect.stringMatching(/.+/),
});

const setup: GameSetup = {
  gameId: "ref-game",
  home: { id: "ref-home", name: "Reference Home" },
  away: { id: "ref-away", name: "Reference Away" },
  rosters: {
    home: {
      teamId: "ref-home",
      entries: [
        { playerId: "home-7", jerseyNumber: 7 },
        { playerId: "home-22", jerseyNumber: 22 },
      ],
    },
    away: { teamId: "ref-away", entries: [{ playerId: "away-1", jerseyNumber: 1 }] },
  },
  startingContext: { possession: "home", ballPosition: { side: "own", yardLine: 25 } },
  versions: PROTOTYPE_VERSIONS,
};

const play: PlayRevision = {
  playId: "ref-play-1",
  gameId: "ref-game",
  orderKey: "0100",
  revision: 1,
  payloadVersion: 1,
  captureCompleteness: "complete",
  reviewStatus: "confirmed",
  observation: {
    family: "rush",
    outcome: "rush",
    period: 1,
    segments: [
      { kind: "rush", ballCarrier: { kind: "identified", playerId: "home-22" }, yards: 4 },
    ],
  },
};

const snapshot = copyOf({
  gameId: "ref-game",
  gameRevision: 2,
  cursor: "opaque-cursor-2",
  plays: [play],
  projection: calculateGame({ setup, plays: [play] }, PROTOTYPE_RULESET),
});

const without = (key: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(snapshot).filter(([entryKey]) => entryKey !== key));

const pathsOf = (result: ContractResult<GameSnapshot>): readonly string[] =>
  result.ok ? [] : result.issues.map((issue) => JSON.stringify(issue.path));

describe("parseGameSnapshot", () => {
  it("returns the authoritative state of a game", () => {
    expectTypeOf(parseGameSnapshot).parameters.toEqualTypeOf<[input: unknown]>();
    expectTypeOf(parseGameSnapshot).returns.toEqualTypeOf<ContractResult<GameSnapshot>>();
    expectTypeOf<GameSnapshot["cursor"]>().toEqualTypeOf<string>();
    expectTypeOf<GameSnapshot["plays"]>().toEqualTypeOf<readonly PlayRevision[]>();
  });

  describe("valid input", () => {
    it("accepts a snapshot with its plays and projection", () => {
      expect(parse(snapshot)).toStrictEqual({ ok: true, value: snapshot });
    });

    it("accepts a game without plays", () => {
      const empty = {
        ...snapshot,
        plays: [],
        projection: copyOf(calculateGame({ setup, plays: [] }, PROTOTYPE_RULESET)),
      };

      expect(parse(empty)).toStrictEqual({ ok: true, value: empty });
    });

    it("is deterministic and leaves a frozen input unchanged", () => {
      const input = copyOf(snapshot);

      const first = parse(input);
      const second = parse(input);

      expect(second).toStrictEqual(first);
      expect(input).toStrictEqual(snapshot);
    });
  });

  describe("invalid input", () => {
    it.each([
      { name: "a body that is not an object", input: ["ref-game"], paths: [[]] },
      { name: "a missing game ID", input: without("gameId"), paths: [["gameId"]] },
      { name: "a missing cursor", input: without("cursor"), paths: [["cursor"]] },
      { name: "an empty cursor", input: { ...snapshot, cursor: "" }, paths: [["cursor"]] },
      {
        name: "a game revision of zero",
        input: { ...snapshot, gameRevision: 0 },
        paths: [["gameRevision"]],
      },
      {
        name: "a fractional game revision",
        input: { ...snapshot, gameRevision: 1.5 },
        paths: [["gameRevision"]],
      },
      {
        name: "plays that are not a list",
        input: { ...snapshot, plays: "none" },
        paths: [["plays"]],
      },
      { name: "a missing projection", input: without("projection"), paths: [["projection"]] },
      {
        name: "a projection with an invalid engine version",
        input: {
          ...snapshot,
          projection: {
            ...snapshot.projection,
            versions: { ...snapshot.projection.versions, engine: "latest" },
          },
        },
        paths: [["projection", "versions", "engine"]],
      },
      { name: "an unexpected key", input: { ...snapshot, extra: true }, paths: [["extra"]] },
    ])("rejects $name at its path", ({ input, paths }) => {
      const result = parse(input);

      expect(result.ok).toBe(false);
      expect(pathsOf(result).map((path) => JSON.parse(path))).toStrictEqual(paths);
    });

    it("reports an unsupported play payload version at the play", () => {
      const result = parse({ ...snapshot, plays: [{ ...play, payloadVersion: 2 }] });

      expect(result).toStrictEqual({
        ok: false,
        issues: [issueAt("unsupported_payload_version", "plays", 0, "payloadVersion")],
      });
    });

    it("reports an invalid play at its index", () => {
      const result = parse({ ...snapshot, plays: [play, { ...play, orderKey: "" }] });

      expect(pathsOf(result).map((path) => JSON.parse(path))).toStrictEqual([
        ["plays", 1, "orderKey"],
      ]);
    });
  });
});
