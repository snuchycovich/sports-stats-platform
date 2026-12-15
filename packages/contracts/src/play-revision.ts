import type { PlayRevision } from "@stats/domain";
import { z } from "zod";
import { toContractIssues, toContractResult } from "./contract-result";
import type { ContractResult } from "./contract-result";
import { playObservationSchema } from "./play-observation";

/**
 * Play payload versions that `parsePlayRevision` accepts.
 * See docs/technical/domain-model.md, "Ordered log and revisions".
 */
export const SUPPORTED_PAYLOAD_VERSIONS: readonly PlayRevision["payloadVersion"][] = [1];

const envelopeHeaderSchema = z.looseObject({ payloadVersion: z.unknown().optional() });

export const playRevisionV1Schema = z.strictObject({
  playId: z.string(),
  gameId: z.string(),
  orderKey: z.string().min(1),
  revision: z.number().int().min(1),
  payloadVersion: z.literal(1),
  captureCompleteness: z.enum(["minimal", "needs_details", "complete"]),
  reviewStatus: z.enum(["draft", "needs_review", "confirmed"]),
  observation: playObservationSchema,
});

const unsupportedPayloadVersion: ContractResult<PlayRevision> = {
  ok: false,
  issues: [
    {
      path: ["payloadVersion"],
      code: "unsupported_payload_version",
      message: "The payload version is not supported.",
    },
  ],
};

/**
 * JSON Schema (draft 2020-12) of the play revisions `parsePlayRevision` accepts, as plain data
 * to embed in API descriptions; it has no `$schema` key. Refinements are not represented.
 * See docs/adr/ADR-008-openapi-contract-and-api-reference.md, decision 2.
 */
export const playRevisionJsonSchema = (): Readonly<Record<string, unknown>> =>
  Object.fromEntries(
    Object.entries(z.toJSONSchema(playRevisionV1Schema)).filter(([key]) => key !== "$schema"),
  );

/**
 * Parses a play revision envelope. The payload version is read first and selects the parser, so
 * an unsupported version is reported without parsing the observation.
 * See docs/technical/domain-model.md, "Ordered log and revisions".
 */
export const parsePlayRevision = (input: unknown): ContractResult<PlayRevision> => {
  const header = envelopeHeaderSchema.safeParse(input);
  if (!header.success) {
    return { ok: false, issues: toContractIssues(header.error) };
  }
  switch (header.data.payloadVersion) {
    case 1:
      return toContractResult(playRevisionV1Schema.safeParse(input));
    default:
      return unsupportedPayloadVersion;
  }
};
