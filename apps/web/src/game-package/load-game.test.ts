import { parseGamePackage } from "@stats/contracts";
import type { ContractIssue, GamePackage } from "@stats/contracts";
import { PROTOTYPE_RULESET, calculateGame } from "@stats/domain";
import type { EngineOutput, GameSetup, Ruleset } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import { describe, expect, expectTypeOf, it } from "vitest";
import { createSeedGamePackageSource, loadGame } from "./load-game";
import type { GamePackageSource, LoadedGame } from "./load-game";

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
const referenceGameId = referenceGameSetup.gameId;

const referencePackage = (gameRevision: number): GamePackage =>
  deepFreeze({ setup: JSON.parse(JSON.stringify(referenceGameSetup)), gameRevision });

/** A source that finds every game ID, with the given raw data. */
const sourceOf = (data: unknown): GamePackageSource => ({
  load: async () => ({ kind: "found", data }),
});

const issueAt = (path: readonly (string | number)[], code: string) => ({
  path,
  code,
  message: expect.stringMatching(/.+/),
});

describe("types", () => {
  it("describe a port with a typed response around an untrusted payload", () => {
    expectTypeOf<GamePackageSource["load"]>().toEqualTypeOf<
      (
        gameId: string,
      ) => Promise<
        { readonly kind: "found"; readonly data: unknown } | { readonly kind: "not_found" }
      >
    >();
    expectTypeOf(createSeedGamePackageSource).returns.toEqualTypeOf<GamePackageSource>();
  });

  it("describe the four load outcomes", () => {
    expectTypeOf(loadGame).parameters.toEqualTypeOf<[source: GamePackageSource, gameId: string]>();
    expectTypeOf(loadGame).returns.toEqualTypeOf<Promise<LoadedGame>>();
    expectTypeOf<LoadedGame>().toEqualTypeOf<
      | {
          readonly kind: "ready";
          readonly setup: GameSetup;
          readonly gameRevision: number;
          readonly ruleset: Ruleset;
          readonly output: EngineOutput;
        }
      | { readonly kind: "invalid"; readonly issues: readonly ContractIssue[] }
      | { readonly kind: "not_found" }
      | { readonly kind: "unavailable" }
    >();
  });
});

describe("createSeedGamePackageSource", () => {
  it("finds the reference game as a valid package of plain JSON data at revision 1", async () => {
    const response = await createSeedGamePackageSource().load(referenceGameId);

    expect(response.kind).toBe("found");
    const data = response.kind === "found" ? response.data : undefined;
    expect(parseGamePackage(data)).toStrictEqual({
      ok: true,
      value: { setup: referenceGameSetup, gameRevision: 1 },
    });
    expect(JSON.parse(JSON.stringify(data))).toStrictEqual(data);
  });

  it("returns a fresh copy on every load, never the fixture itself", async () => {
    const source = createSeedGamePackageSource();
    const first = await source.load(referenceGameId);
    const second = await source.load(referenceGameId);

    expect(second).toStrictEqual(first);
    expect(second).not.toBe(first);
    expect(second.kind === "found" ? second.data : undefined).not.toBe(
      first.kind === "found" ? first.data : undefined,
    );
  });

  it("does not find an unknown game ID", async () => {
    expect(await createSeedGamePackageSource().load("unknown-game")).toStrictEqual({
      kind: "not_found",
    });
  });
});

describe("loadGame", () => {
  describe("with the seed source and the reference game", () => {
    it("is ready at home 1st & 10 on its own 25, with the fixture's teams", async () => {
      const result = await loadGame(createSeedGamePackageSource(), referenceGameId);

      expect(result.kind).toBe("ready");
      if (result.kind !== "ready") {
        return;
      }
      expect(result.setup).toStrictEqual(referenceGameSetup);
      expect(result.setup.home).toStrictEqual(referenceGameSetup.home);
      expect(result.setup.away).toStrictEqual(referenceGameSetup.away);
      expect(result.output.situation).toStrictEqual({
        possession: "home",
        down: 1,
        ballPosition: { side: "own", yardLine: 25 },
        lineToGain: { kind: "position", position: { side: "own", yardLine: 35 } },
      });
    });

    it("passes the package's game revision through unchanged", async () => {
      const source = createSeedGamePackageSource();
      const response = await source.load(referenceGameId);
      const parsed = parseGamePackage(response.kind === "found" ? response.data : undefined);

      const result = await loadGame(source, referenceGameId);

      expect(parsed.ok).toBe(true);
      expect(result).toMatchObject({
        kind: "ready",
        gameRevision: parsed.ok ? parsed.value.gameRevision : Number.NaN,
      });
    });

    it("resolves the ruleset named by the setup", async () => {
      const result = await loadGame(createSeedGamePackageSource(), referenceGameId);

      expect(result).toMatchObject({ kind: "ready", ruleset: PROTOTYPE_RULESET });
    });

    it("calculates the output from an empty play log", async () => {
      const result = await loadGame(createSeedGamePackageSource(), referenceGameId);

      expect(result).toMatchObject({
        kind: "ready",
        output: calculateGame({ setup: referenceGameSetup, plays: [] }, ruleset),
      });
    });

    it("gives the same JSON-safe result on every load", async () => {
      const first = await loadGame(createSeedGamePackageSource(), referenceGameId);
      const second = await loadGame(createSeedGamePackageSource(), referenceGameId);

      expect(second).toStrictEqual(first);
      expect(JSON.parse(JSON.stringify(first))).toStrictEqual(first);
    });
  });

  it("passes any valid package's game revision through unchanged", async () => {
    const result = await loadGame(sourceOf(referencePackage(7)), referenceGameId);

    expect(result).toMatchObject({ kind: "ready", gameRevision: 7 });
  });

  it("reports an unknown game ID as not_found", async () => {
    const result = await loadGame(createSeedGamePackageSource(), "unknown-game");

    expect(result).toStrictEqual({ kind: "not_found" });
  });

  it.each<{ name: string; load: GamePackageSource["load"] }>([
    { name: "rejects", load: async () => Promise.reject(new Error("network down")) },
    {
      name: "throws",
      load: () => {
        throw new Error("network down");
      },
    },
  ])("reports a source that $name as unavailable", async ({ load }) => {
    const result = await loadGame({ load }, referenceGameId);

    expect(result).toStrictEqual({ kind: "unavailable" });
  });

  it("reports malformed data as invalid with the contract issues, leaving it unchanged", async () => {
    const malformed = deepFreeze({
      setup: { ...JSON.parse(JSON.stringify(referenceGameSetup)), away: referenceGameSetup.home },
      gameRevision: 0,
    });
    const expected = parseGamePackage(malformed);
    const snapshot = structuredClone(malformed);

    const result = await loadGame(sourceOf(malformed), referenceGameId);

    expect(expected.ok).toBe(false);
    expect(result).toStrictEqual({ kind: "invalid", issues: expected.ok ? [] : expected.issues });
    expect(malformed).toStrictEqual(snapshot);
  });

  it("reports a package with an unknown ruleset as invalid with unsupported_ruleset", async () => {
    const unknownRuleset = deepFreeze({
      setup: {
        ...JSON.parse(JSON.stringify(referenceGameSetup)),
        versions: { ...referenceGameSetup.versions, ruleset: "unknown-rules/1.0.0" },
      },
      gameRevision: 1,
    });

    const result = await loadGame(sourceOf(unknownRuleset), referenceGameId);

    expect(result).toStrictEqual({
      kind: "invalid",
      issues: [issueAt(["setup", "versions", "ruleset"], "unsupported_ruleset")],
    });
  });

  it("reports a valid package for another game as invalid with game_mismatch", async () => {
    const result = await loadGame(sourceOf(referencePackage(1)), "another-game");

    expect(result).toStrictEqual({
      kind: "invalid",
      issues: [issueAt(["setup", "gameId"], "game_mismatch")],
    });
  });

  it.each<{ name: string; data: unknown }>([
    { name: "null", data: null },
    { name: "undefined", data: undefined },
    { name: "a string", data: "not a package" },
    { name: "a number", data: 42 },
    { name: "an array", data: [referenceGameSetup] },
    { name: "an empty object", data: {} },
    { name: "a setup without its package", data: referenceGameSetup },
  ])("never throws when the source finds $name", async ({ data }) => {
    const result = await loadGame(sourceOf(data), referenceGameId);

    expect(result.kind).toBe("invalid");
  });
});
