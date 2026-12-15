import type { PlayRevision } from "@stats/domain";
import { z } from "zod";
import { toContractIssues } from "./contract-result";
import type { ContractIssue, ContractResult } from "./contract-result";
import { parsePlayRevision, playRevisionV1Schema } from "./play-revision";

/**
 * The next revision of a play and why it replaces the current one.
 * See docs/adr/ADR-007-resource-oriented-play-api.md, decision 1.
 */
export type PlayCorrection = {
  readonly play: PlayRevision;
  readonly reason: string;
};

/** A correction reason: a string with at least one non-blank character. */
export const correctionReasonSchema = z
  .string()
  .refine((reason) => reason.trim() !== "", {
    message: "The reason must not be blank.",
    params: { code: "required" },
  })
  .meta({ pattern: "\\S" });

/** The play is checked by `parsePlayRevision`, which also reports it missing. */
const correctionShapeSchema = z.strictObject({
  play: z.unknown().optional(),
  reason: correctionReasonSchema,
});

const playOf = (input: unknown): unknown =>
  typeof input === "object" && input !== null ? Reflect.get(input, "play") : undefined;

const underPlay = (issues: readonly ContractIssue[]): readonly ContractIssue[] =>
  issues.map((issue) => ({ ...issue, path: ["play", ...issue.path] }));

/**
 * Parses a correction body: the reason is checked, and the play is parsed with the play revision
 * contract, so an unsupported payload version is reported as it is for a create.
 * See docs/adr/ADR-007-resource-oriented-play-api.md, decision 1.
 */
export const parsePlayCorrection = (input: unknown): ContractResult<PlayCorrection> => {
  const shape = correctionShapeSchema.safeParse(input);
  const play = parsePlayRevision(playOf(input));
  if (shape.success && play.ok) {
    return { ok: true, value: { play: play.value, reason: shape.data.reason } };
  }
  return {
    ok: false,
    issues: [
      ...(shape.success ? [] : toContractIssues(shape.error)),
      ...(play.ok ? [] : underPlay(play.issues)),
    ],
  };
};

/**
 * JSON Schema (draft 2020-12) of the correction bodies `parsePlayCorrection` accepts, as plain
 * data without a `$schema` key. The reason's non-blank rule is the pattern `\S`.
 * See docs/adr/ADR-008-openapi-contract-and-api-reference.md, decision 2.
 */
export const playCorrectionJsonSchema = (): Readonly<Record<string, unknown>> =>
  Object.fromEntries(
    Object.entries(
      z.toJSONSchema(
        z.strictObject({ play: playRevisionV1Schema, reason: correctionReasonSchema }),
      ),
    ).filter(([key]) => key !== "$schema"),
  );
