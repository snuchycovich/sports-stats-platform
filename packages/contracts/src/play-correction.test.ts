import type { PlayRevision } from "@stats/domain";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { ContractResult } from "./contract-result";
import { parsePlayCorrection, playCorrectionJsonSchema } from "./play-correction";
import type { PlayCorrection } from "./play-correction";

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

const parse = (input: unknown) => parsePlayCorrection(deepFreeze(input));

const issueAt = (path: Path, code: string) => ({
  path,
  code,
  message: expect.stringMatching(/.+/),
});

const play: PlayRevision = {
  playId: "ref-play-6",
  gameId: "ref-game",
  orderKey: "0600",
  revision: 2,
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

const correction = { play, reason: "Wrong yardage" };

describe("parsePlayCorrection", () => {
  it("returns the play and its reason", () => {
    const result = parse(correction);

    expectTypeOf(result).toEqualTypeOf<ContractResult<PlayCorrection>>();
    expectTypeOf<PlayCorrection>().toEqualTypeOf<{
      readonly play: PlayRevision;
      readonly reason: string;
    }>();
    expect(result).toStrictEqual({ ok: true, value: correction });
  });

  it.each(["", "   ", "\t\n"])("rejects the blank reason %j as required", (reason) => {
    expect(parse({ ...correction, reason })).toStrictEqual({
      ok: false,
      issues: [issueAt(["reason"], "required")],
    });
  });

  it.each([
    { name: "a missing reason", input: { play } },
    { name: "a reason that is a number", input: { play, reason: 7 } },
    { name: "a null reason", input: { play, reason: null } },
  ])("rejects $name", ({ input }) => {
    expect(parse(input)).toStrictEqual({
      ok: false,
      issues: [issueAt(["reason"], "invalid_type")],
    });
  });

  it("validates the play with the play revision contract", () => {
    expect(parse({ ...correction, play: { ...play, payloadVersion: 2 } })).toStrictEqual({
      ok: false,
      issues: [issueAt(["play", "payloadVersion"], "unsupported_payload_version")],
    });
  });

  it("requires the play", () => {
    expect(parse({ reason: "Wrong yardage" })).toStrictEqual({
      ok: false,
      issues: [issueAt(["play"], "invalid_type")],
    });
  });

  it("reports play and reason problems together", () => {
    const result = parse({ play: { ...play, orderKey: "" }, reason: " " });

    expect(result.ok ? [] : result.issues.map((issue) => issue.path)).toStrictEqual([
      ["reason"],
      ["play", "orderKey"],
    ]);
  });

  it("rejects unknown keys", () => {
    expect(parse({ ...correction, comment: "not part of the contract" })).toStrictEqual({
      ok: false,
      issues: [issueAt(["comment"], "unrecognized_keys")],
    });
  });

  it.each([null, "Wrong yardage", [correction], 7])("rejects the non-object %j", (input) => {
    expect(parse(input).ok).toBe(false);
  });
});

describe("playCorrectionJsonSchema", () => {
  it("is plain JSON data without a $schema key", () => {
    const schema = playCorrectionJsonSchema();

    expect(JSON.parse(JSON.stringify(schema))).toStrictEqual(schema);
    expect(schema).not.toHaveProperty("$schema");
  });

  it("requires the play and a non-blank reason, and nothing else", () => {
    expect(playCorrectionJsonSchema()).toMatchObject({
      type: "object",
      required: ["play", "reason"],
      additionalProperties: false,
      properties: { reason: { type: "string", pattern: "\\S" } },
    });
  });
});
