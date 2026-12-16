import {
  gamePackageJsonSchema,
  gameProjectionJsonSchema,
  playCorrectionJsonSchema,
  playRevisionJsonSchema,
} from "@stats/contracts";

type JsonSchema = Readonly<Record<string, unknown>>;

const JSON_MEDIA_TYPE = "application/json";

const ref = (name: string): JsonSchema => ({ $ref: `#/components/schemas/${name}` });

const json = (description: string, schema: JsonSchema) => ({
  description,
  content: { [JSON_MEDIA_TYPE]: { schema } },
});

const pathParameter = (name: string, description: string) => ({
  name,
  in: "path",
  required: true,
  description,
  schema: { type: "string" },
});

const headerParameter = (name: string, description: string, schema: JsonSchema) => ({
  name,
  in: "header",
  required: true,
  description,
  schema,
});

const idempotencyKeyParameter = headerParameter(
  "Idempotency-Key",
  "A client-generated key for this command. Repeating it with identical content returns the recorded result and writes nothing; reusing it with other content is rejected.",
  { type: "string", minLength: 1 },
);

const gameIdParameter = pathParameter("gameId", "The prepared game.");

const error = (description: string) => json(description, ref("ApiError"));

/** Error bodies of `ErrorFormatModule`; see docs/adr/ADR-003-runtime-schema-library.md, decision 3. */
const errorSchemas: Readonly<Record<string, JsonSchema>> = {
  ContractIssue: {
    type: "object",
    properties: {
      path: { type: "array", items: { type: ["string", "integer"] } },
      code: { type: "string" },
      message: { type: "string" },
    },
    required: ["path", "code", "message"],
    additionalProperties: false,
  },
  ApiError: {
    type: "object",
    properties: {
      error: {
        type: "object",
        properties: {
          code: { type: "string" },
          message: { type: "string" },
          details: { type: "array", items: ref("ContractIssue") },
        },
        required: ["code", "message"],
        additionalProperties: false,
      },
    },
    required: ["error"],
    additionalProperties: false,
  },
  StaleGameRevisionError: {
    type: "object",
    properties: {
      error: {
        type: "object",
        properties: {
          code: { const: "stale_game_revision" },
          message: { type: "string" },
          current: {
            type: "object",
            properties: { gameRevision: { type: "integer" } },
            required: ["gameRevision"],
            additionalProperties: false,
          },
        },
        required: ["code", "message", "current"],
        additionalProperties: false,
      },
    },
    required: ["error"],
    additionalProperties: false,
  },
  StaleRevisionError: {
    type: "object",
    properties: {
      error: {
        type: "object",
        properties: {
          code: { const: "stale_revision" },
          message: { type: "string" },
          current: ref("PlayRevision"),
        },
        required: ["code", "message", "current"],
        additionalProperties: false,
      },
    },
    required: ["error"],
    additionalProperties: false,
  },
};

const revisionHeader = (description: string) => ({
  description,
  schema: { type: "integer" },
});

const projection = {
  ...json(
    "The provisional game projection: situations, statistics, and issues, recalculated from the current plays. A repeated command returns the current projection, not the one of its first answer.",
    ref("GameProjection"),
  ),
  headers: {
    "X-Game-Revision": revisionHeader(
      "The game revision the command committed at. A repeated command acknowledges the revision of its first commit.",
    ),
    "X-Projection-Game-Revision": revisionHeader(
      "The game revision the returned projection is calculated from.",
    ),
  },
};

/**
 * The OpenAPI 3.1 description of the API, as plain data. Body schemas come from the shared
 * contracts; nothing here depends on how the document is displayed.
 * See docs/adr/ADR-008-openapi-contract-and-api-reference.md.
 */
export const createOpenApiDocument = (): JsonSchema => ({
  openapi: "3.1.1",
  info: {
    title: "Sports Statistics Platform API",
    version: "0.1.0",
    description:
      "Records play observations for prepared games and returns the provisional projection. See ADR-007.",
  },
  paths: {
    "/health": {
      get: {
        operationId: "getHealth",
        summary: "Report the API status and supported versions",
        responses: { "200": json("The API is running.", ref("Health")) },
      },
    },
    "/games/{gameId}/package": {
      get: {
        operationId: "getGamePackage",
        summary: "Download a prepared game's package",
        description:
          "Returns what a device needs to prepare a game for capture: the teams, rosters, starting context, ruleset and statistical-policy references, and the current game revision. The package is checked against the shared contract before it is sent.",
        parameters: [gameIdParameter],
        responses: {
          "200": json("The game is prepared; the body is its package.", ref("GamePackage")),
          "404": error("`not_found`: no game with this ID is prepared."),
        },
      },
    },
    "/games/{gameId}/plays": {
      post: {
        operationId: "createPlay",
        summary: "Create a play",
        description:
          "The body is the play at revision 1, in the game of the path. Yards must fit the field of the game's ruleset: from −(field length − 1) to field length − 1. A retry with the same `Idempotency-Key` and identical content is recognized before its game revision is checked.",
        parameters: [
          gameIdParameter,
          idempotencyKeyParameter,
          headerParameter(
            "X-Expected-Game-Revision",
            "The game revision the client last saw, as a non-negative integer.",
            { type: "string", pattern: "^[0-9]+$" },
          ),
        ],
        requestBody: {
          required: true,
          content: { [JSON_MEDIA_TYPE]: { schema: ref("PlayRevision") } },
        },
        responses: {
          "201": projection,
          "400": error(
            "`idempotency_key_required` or `expected_game_revision_required`: a header is missing. `invalid_payload`: the play breaks the contract, targets another game, or has yards beyond the field; `details` lists the issues.",
          ),
          "404": error("`not_found`: the game is not prepared."),
          "409": json(
            "`stale_game_revision`: the game is at another revision; `current.gameRevision` is that revision. Nothing was written.",
            ref("StaleGameRevisionError"),
          ),
          "422": error(
            "`idempotency_key_reused`: the key was already used with other content. Nothing was written.",
          ),
        },
      },
    },
    "/games/{gameId}/plays/{playId}": {
      put: {
        operationId: "correctPlay",
        summary: "Correct a play",
        description:
          "Records the next revision of the play. The play keeps its ID and place in the order; previous revisions are retained.",
        parameters: [
          gameIdParameter,
          pathParameter("playId", "The play to correct."),
          idempotencyKeyParameter,
          {
            name: "If-Match",
            in: "header",
            required: true,
            description: 'The play revision the client last saw, as an entity tag such as `"1"`.',
            schema: { type: "string", pattern: '^"[0-9]+"$' },
          },
        ],
        requestBody: {
          required: true,
          content: { [JSON_MEDIA_TYPE]: { schema: ref("PlayCorrection") } },
        },
        responses: {
          "200": projection,
          "400": error(
            "`idempotency_key_required`: the header is missing. `invalid_payload`: the play breaks the contract, is not the targeted play, does not follow the expected revision, or has yards beyond the field.",
          ),
          "404": error("`not_found`: the game is not prepared or the play does not exist."),
          "409": json(
            "`stale_revision`: the play has a newer revision; `current` is that revision. Nothing was written.",
            ref("StaleRevisionError"),
          ),
          "422": error(
            "`idempotency_key_reused`: the key was already used with other content, including another reason. Nothing was written.",
          ),
          "428": error("`precondition_required`: `If-Match` is missing or malformed."),
        },
      },
    },
  },
  components: {
    schemas: {
      GamePackage: gamePackageJsonSchema(),
      PlayRevision: playRevisionJsonSchema(),
      PlayCorrection: playCorrectionJsonSchema(),
      GameProjection: gameProjectionJsonSchema(),
      Health: {
        type: "object",
        properties: {
          status: { const: "ok" },
          engineVersion: { type: "string" },
          payloadVersions: { type: "array", items: { type: "integer" } },
        },
        required: ["status", "engineVersion", "payloadVersions"],
        additionalProperties: false,
      },
      ...errorSchemas,
    },
  },
});
