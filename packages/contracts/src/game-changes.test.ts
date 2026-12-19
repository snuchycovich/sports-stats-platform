import { ENGINE_VERSION, PROTOTYPE_VERSIONS } from "@stats/domain";
import type { EngineVersionReferences, PlayRevision } from "@stats/domain";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { ContractResult } from "./contract-result";
import { parseGameChanges } from "./game-changes";
import type { GameChanges } from "./game-changes";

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

const parse = (input: unknown) => parseGameChanges(deepFreeze(input));

const issueAt = (code: string, ...path: Path) => ({
  path,
  code,
  message: expect.stringMatching(/.+/),
});

const rush = (yards: number) =>
  ({
    family: "rush",
    outcome: "rush",
    period: 1,
    segments: [{ kind: "rush", ballCarrier: { kind: "identified", playerId: "home-22" }, yards }],
  }) as const;

const playAt = (playId: string, revision: number, yards: number): PlayRevision => ({
  playId,
  gameId: "ref-game",
  orderKey: "0100",
  revision,
  payloadVersion: 1,
  captureCompleteness: "complete",
  reviewStatus: "confirmed",
  observation: rush(yards),
});

const play = playAt("ref-play-1", 1, 4);
const correction = playAt("ref-play-1", 2, 9);

const versions: EngineVersionReferences = { ...PROTOTYPE_VERSIONS, engine: ENGINE_VERSION };

const changes = copyOf({
  changes: [
    { cursor: "opaque-cursor-3", gameRevision: 3, play },
    { cursor: "opaque-cursor-4", gameRevision: 4, play: correction },
  ],
  nextCursor: "opaque-cursor-4",
  gameRevision: 4,
  projection: { versions },
});

const without = (key: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(changes).filter(([entryKey]) => entryKey !== key));

const pathsOf = (result: ContractResult<GameChanges>): readonly Path[] =>
  result.ok ? [] : result.issues.map((issue) => issue.path);

describe("parseGameChanges", () => {
  it("returns the changes after a cursor", () => {
    expectTypeOf(parseGameChanges).parameters.toEqualTypeOf<[input: unknown]>();
    expectTypeOf(parseGameChanges).returns.toEqualTypeOf<ContractResult<GameChanges>>();
    expectTypeOf<GameChanges["nextCursor"]>().toEqualTypeOf<string>();
    expectTypeOf<GameChanges["changes"][number]["play"]>().toEqualTypeOf<PlayRevision>();
    expectTypeOf<GameChanges["projection"]["versions"]>().toEqualTypeOf<EngineVersionReferences>();
  });

  describe("valid input", () => {
    it("accepts changes in game revision order", () => {
      expect(parse(changes)).toStrictEqual({ ok: true, value: changes });
    });

    it("accepts no changes, for a client that is up to date", () => {
      const upToDate = { ...changes, changes: [], nextCursor: "opaque-cursor-2" };

      expect(parse(upToDate)).toStrictEqual({ ok: true, value: upToDate });
    });

    it("is deterministic and leaves a frozen input unchanged", () => {
      const input = copyOf(changes);

      const first = parse(input);
      const second = parse(input);

      expect(second).toStrictEqual(first);
      expect(input).toStrictEqual(changes);
    });
  });

  describe("invalid input", () => {
    it.each([
      { name: "a body that is not an object", input: ["ref-game"], paths: [[]] },
      { name: "a missing next cursor", input: without("nextCursor"), paths: [["nextCursor"]] },
      {
        name: "an empty next cursor",
        input: { ...changes, nextCursor: "" },
        paths: [["nextCursor"]],
      },
      {
        name: "a game revision of zero",
        input: { ...changes, gameRevision: 0 },
        paths: [["gameRevision"]],
      },
      {
        name: "changes that are not a list",
        input: { ...changes, changes: {} },
        paths: [["changes"]],
      },
      {
        name: "a change without a cursor",
        input: { ...changes, changes: [{ gameRevision: 3, play }] },
        paths: [["changes", 0, "cursor"]],
      },
      {
        name: "a change with a game revision of zero",
        input: {
          ...changes,
          changes: [changes.changes[0], { ...changes.changes[1], gameRevision: 0 }],
        },
        paths: [["changes", 1, "gameRevision"]],
      },
      { name: "a missing projection", input: without("projection"), paths: [["projection"]] },
      {
        name: "projection metadata with an invalid engine version",
        input: { ...changes, projection: { versions: { ...versions, engine: "latest" } } },
        paths: [["projection", "versions", "engine"]],
      },
      {
        name: "a full projection where only its metadata belongs",
        input: { ...changes, projection: { versions, situation: null } },
        paths: [["projection", "situation"]],
      },
      { name: "an unexpected key", input: { ...changes, extra: true }, paths: [["extra"]] },
    ])("rejects $name at its path", ({ input, paths }) => {
      const result = parse(input);

      expect(result.ok).toBe(false);
      expect(pathsOf(result)).toStrictEqual(paths);
    });

    it("reports an unsupported play payload version at the play of its change", () => {
      const result = parse({
        ...changes,
        changes: [{ ...changes.changes[0], play: { ...play, payloadVersion: 2 } }],
      });

      expect(result).toStrictEqual({
        ok: false,
        issues: [issueAt("unsupported_payload_version", "changes", 0, "play", "payloadVersion")],
      });
    });

    it("reports an invalid play at the index of its change", () => {
      const result = parse({
        ...changes,
        changes: [
          changes.changes[0],
          { ...changes.changes[1], play: { ...correction, orderKey: "" } },
        ],
      });

      expect(pathsOf(result)).toStrictEqual([["changes", 1, "play", "orderKey"]]);
    });
  });
});
