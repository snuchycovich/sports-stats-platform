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

const projection = json(
  "The provisional game projection: situations, statistics, and issues, recalculated from the current plays.",
  ref("GameProjection"),
);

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
          "The body is the play at revision 1, in the game of the path. Yards must fit the field of the game's ruleset: from −(field length − 1) to field length − 1.",
        parameters: [gameIdParameter],
        requestBody: {
          required: true,
          content: { [JSON_MEDIA_TYPE]: { schema: ref("PlayRevision") } },
        },
        responses: {
          "201": projection,
          "400": error(
            "`invalid_payload`: the play breaks the contract, targets another game, or has yards beyond the field. `details` lists the issues.",
          ),
          "404": error("`not_found`: the game is not prepared."),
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
            "`invalid_payload`: the play breaks the contract, is not the targeted play, does not follow the expected revision, or has yards beyond the field.",
          ),
          "404": error("`not_found`: the game is not prepared or the play does not exist."),
          "409": json(
            "`stale_revision`: the play has a newer revision; `current` is that revision. Nothing was written.",
            ref("StaleRevisionError"),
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
