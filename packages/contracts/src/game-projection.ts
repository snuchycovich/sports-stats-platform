import { z } from "zod";
import { fieldPositionSchema, versionSchema } from "./game-package";

const count = z.number().int().min(0);
const yards = z.number().int();
const teamSide = z.enum(["home", "away"]);

const situationSchema = z.strictObject({
  possession: teamSide,
  down: z.literal([1, 2, 3, 4]),
  ballPosition: fieldPositionSchema,
  lineToGain: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("goal") }),
    z.strictObject({ kind: z.literal("position"), position: fieldPositionSchema }),
  ]),
});

const rushingSchema = z.strictObject({ attempts: count, yards });
const passingSchema = z.strictObject({ attempts: count, completions: count, yards });

const subjectSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("player"), playerId: z.string() }),
  z.strictObject({ kind: z.literal("team") }),
  z.strictObject({
    kind: z.literal("unresolved"),
    observedJersey: z.number().int().min(0).max(99).exactOptional(),
  }),
]);

const teamStatLineSchema = z.strictObject({
  team: teamSide,
  rushing: rushingSchema,
  passing: passingSchema,
  firstDowns: z.strictObject({ rushing: count, passing: count }),
  totalOffenseYards: yards,
});

/** The three versions a projection is calculated with. */
export const projectionVersionsSchema = z.strictObject({
  ruleset: versionSchema,
  statisticalPolicy: versionSchema,
  engine: z.templateLiteral([count, ".", count, ".", count]),
});

export const gameProjectionSchema = z.strictObject({
  versions: projectionVersionsSchema,
  situation: situationSchema.nullable(),
  plays: z.array(
    z.strictObject({
      playId: z.string(),
      before: situationSchema.nullable(),
      after: situationSchema.nullable(),
    }),
  ),
  teamStats: z.strictObject({ home: teamStatLineSchema, away: teamStatLineSchema }),
  playerStats: z.array(
    z.strictObject({
      team: teamSide,
      subject: subjectSchema,
      rushing: rushingSchema,
      passing: passingSchema,
      receiving: z.strictObject({ receptions: count, yards }),
    }),
  ),
  issues: z.array(
    z.strictObject({
      code: z.enum([
        "unresolved_identity",
        "missing_details",
        "unsupported_consequence",
        "inconsistent_consequence",
      ]),
      playId: z.string(),
    }),
  ),
});

/**
 * JSON Schema (draft 2020-12) of the game projection the engine returns (`EngineOutput`), as
 * plain data without a `$schema` key, to describe API responses.
 * See docs/adr/ADR-008-openapi-contract-and-api-reference.md, decision 2.
 */
export const gameProjectionJsonSchema = (): Readonly<Record<string, unknown>> =>
  Object.fromEntries(
    Object.entries(z.toJSONSchema(gameProjectionSchema)).filter(([key]) => key !== "$schema"),
  );
