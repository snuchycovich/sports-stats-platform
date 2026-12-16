import { Validator } from "@seriousme/openapi-schema-validator";
import { parsePlayCorrection, parsePlayRevision } from "@stats/contracts";
import type { GamePackage } from "@stats/contracts";
import type { PlayRevision } from "@stats/domain";
import {
  referenceGameAfterCorrection,
  referenceGameBeforeCorrection,
  referenceGameRevisions,
  referenceGameSetup,
} from "@stats/test-fixtures";
import { Ajv2020 } from "ajv/dist/2020";
import { describe, expect, it } from "vitest";
import { serveWithPreparedGame } from "../persistence/test-api";
import { describeWithDatabase } from "../persistence/test-database";

const preparedGame: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };
const { gameId } = referenceGameSetup;

const PLAYS = "/games/{gameId}/plays";
const PLAY = "/games/{gameId}/plays/{playId}";
const PACKAGE = "/games/{gameId}/package";
const SNAPSHOT = "/games/{gameId}/snapshot";
const CHANGES = "/games/{gameId}/changes";
const JSON_MEDIA_TYPE = "application/json";
const HTTP_METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];

type Operation = {
  readonly parameters?: readonly {
    readonly name: string;
    readonly in: string;
    readonly required?: boolean;
  }[];
  readonly requestBody?: unknown;
  readonly responses: Readonly<Record<string, unknown>>;
};

/** A response that may describe headers next to its body. */
type ResponseWithHeaders = { readonly headers?: Readonly<Record<string, unknown>> };

type OpenApiDocument = {
  readonly openapi: string;
  readonly paths: Readonly<Record<string, Readonly<Record<string, Operation>>>>;
};

/** Every operation the API serves, with its documented status codes. */
const expectedOperations: readonly {
  readonly method: string;
  readonly path: string;
  readonly statuses: readonly string[];
}[] = [
  { method: "get", path: "/health", statuses: ["200"] },
  { method: "post", path: PLAYS, statuses: ["201", "400", "404", "409", "422"] },
  { method: "put", path: PLAY, statuses: ["200", "400", "404", "409", "422", "428"] },
  { method: "get", path: PACKAGE, statuses: ["200", "404"] },
  { method: "get", path: SNAPSHOT, statuses: ["200", "404"] },
  { method: "get", path: CHANGES, statuses: ["200", "400", "404", "410"] },
];

const playAt = (plays: readonly PlayRevision[], index: number): PlayRevision => {
  const play = plays[index];
  if (play === undefined) {
    throw new Error(`The fixture has no play at index ${index}`);
  }
  return play;
};

const play1 = playAt(referenceGameBeforeCorrection, 0);
const play6Revision2 = playAt(referenceGameAfterCorrection, 5);

const withoutKey = (play: PlayRevision, key: string): unknown =>
  Object.fromEntries(Object.entries(play).filter(([name]) => name !== key));

/** Bodies the shared contract accepts or rejects on its schema alone, without refinements. */
const bodySamples: readonly { readonly name: string; readonly body: unknown }[] = [
  ...referenceGameRevisions.map((play) => ({
    name: `${play.playId} revision ${play.revision}`,
    body: play,
  })),
  { name: "a body that is not an object", body: ["ref-play-1"] },
  { name: "a missing play ID", body: withoutKey(play1, "playId") },
  { name: "an empty order key", body: { ...play1, orderKey: "" } },
  { name: "an unsupported payload version", body: { ...play1, payloadVersion: 2 } },
  { name: "an unknown capture completeness", body: { ...play1, captureCompleteness: "partial" } },
  { name: "an unexpected key", body: { ...play1, comment: "not part of the contract" } },
];

/** Correction bodies the shared contract accepts or rejects, including the reason rule. */
const correctionSamples: readonly { readonly name: string; readonly body: unknown }[] = [
  { name: "a valid correction", body: { play: play6Revision2, reason: "Wrong yardage" } },
  { name: "a missing reason", body: { play: play6Revision2 } },
  { name: "an empty reason", body: { play: play6Revision2, reason: "" } },
  { name: "a blank reason", body: { play: play6Revision2, reason: " \t\n" } },
  { name: "a reason that is a number", body: { play: play6Revision2, reason: 7 } },
  { name: "a missing play", body: { reason: "Wrong yardage" } },
  {
    name: "an unsupported payload version",
    body: { play: { ...play6Revision2, payloadVersion: 2 }, reason: "Wrong yardage" },
  },
  {
    name: "an unexpected key",
    body: { play: play6Revision2, reason: "Wrong yardage", comment: "not part of the contract" },
  },
  { name: "a body that is not an object", body: ["Wrong yardage"] },
];

const sorted = (values: readonly string[]): readonly string[] =>
  [...values].sort((a, b) => a.localeCompare(b));

const DOCUMENT_ID = "openapi-document";

/** A JSON pointer fragment into the document; path keys such as `/games/{gameId}` are escaped. */
const pointer = (...segments: readonly string[]): string =>
  `#/${segments
    .map((segment) => encodeURIComponent(segment.replaceAll("~", "~0").replaceAll("/", "~1")))
    .join("/")}`;

/** Validates JSON values against a schema at a pointer, resolving the document's `$ref`s. */
const schemaAt = (document: OpenApiDocument, ...segments: readonly string[]) => {
  const ajv = new Ajv2020({ strict: false, validateFormats: false });
  ajv.addSchema(document, DOCUMENT_ID);
  return ajv.compile({ $ref: `${DOCUMENT_ID}${pointer(...segments)}` });
};

const responseSchema = (document: OpenApiDocument, method: string, path: string, status: string) =>
  schemaAt(
    document,
    "paths",
    path,
    method,
    "responses",
    status,
    "content",
    JSON_MEDIA_TYPE,
    "schema",
  );

describeWithDatabase("GET /openapi.json", (databaseUrl) => {
  const baseUrl = serveWithPreparedGame(databaseUrl, preparedGame);

  const fetchDocument = async (): Promise<OpenApiDocument> => {
    const response = await fetch(`${baseUrl()}/openapi.json`);
    if (response.status !== 200) {
      throw new Error(`GET /openapi.json answered ${response.status}`);
    }
    return (await response.json()) as OpenApiDocument;
  };

  let keyCount = 0;

  /** The game revision a client has last seen; a game that is not prepared has none to read. */
  const gameRevisionFor = async (path: string): Promise<string> => {
    const [, gamePath] = /^(\/games\/[^/]+)\//.exec(path) ?? [];
    const response = await fetch(`${baseUrl()}${gamePath}/package`);
    return response.ok ? String(((await response.json()) as GamePackage).gameRevision) : "0";
  };

  const send = async (method: string, path: string, body: unknown, headers = {}) => {
    keyCount += 1;
    return fetch(`${baseUrl()}${path}`, {
      method,
      headers: {
        "content-type": JSON_MEDIA_TYPE,
        "idempotency-key": `key-${keyCount}`,
        "x-expected-game-revision": await gameRevisionFor(path),
        ...headers,
      },
      body: JSON.stringify(body),
    });
  };

  it("serves the document as JSON", async () => {
    const response = await fetch(`${baseUrl()}/openapi.json`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
  });

  it("is a valid OpenAPI 3.1 document", async () => {
    const document = await fetchDocument();

    expect(document.openapi).toMatch(/^3\.1\.\d+$/);
    expect(await new Validator().validate(document)).toStrictEqual({ valid: true });
  });

  it("documents exactly the operations the API serves", async () => {
    const { paths } = await fetchDocument();

    const documented = Object.entries(paths).flatMap(([path, item]) =>
      Object.keys(item)
        .filter((key) => HTTP_METHODS.includes(key))
        .map((method) => `${method.toUpperCase()} ${path}`),
    );

    expect(sorted(documented)).toStrictEqual(
      sorted(expectedOperations.map(({ method, path }) => `${method.toUpperCase()} ${path}`)),
    );
  });

  it.each(expectedOperations)(
    "documents the status codes of $method $path",
    async ({ method, path, statuses }) => {
      const operation = (await fetchDocument()).paths[path]?.[method];

      expect(sorted(Object.keys(operation?.responses ?? {}))).toStrictEqual(statuses);
    },
  );

  describe("the game package operation", () => {
    it("requires the gameId path parameter", async () => {
      const operation = (await fetchDocument()).paths[PACKAGE]?.["get"];

      expect(operation?.parameters).toStrictEqual([
        expect.objectContaining({ name: "gameId", in: "path", required: true }),
      ]);
    });

    it.each([
      { status: "200", schema: "GamePackage" },
      { status: "404", schema: "ApiError" },
    ])("documents $status with the $schema schema", async ({ status, schema }) => {
      const operation = (await fetchDocument()).paths[PACKAGE]?.["get"];

      expect(operation?.responses[status]).toMatchObject({
        content: { [JSON_MEDIA_TYPE]: { schema: { $ref: `#/components/schemas/${schema}` } } },
      });
    });

    it("matches the real 200 response", async () => {
      const validate = responseSchema(await fetchDocument(), "get", PACKAGE, "200");
      const response = await fetch(`${baseUrl()}/games/${gameId}/package`);

      expect(response.status).toBe(200);
      expect(validate(await response.json())).toBe(true);
    });

    it("matches the real 404 response for an unknown game", async () => {
      const validate = responseSchema(await fetchDocument(), "get", PACKAGE, "404");
      const response = await fetch(`${baseUrl()}/games/unknown-game/package`);

      expect(response.status).toBe(404);
      expect(validate(await response.json())).toBe(true);
    });

    it("describes the package rather than any object", async () => {
      const validate = responseSchema(await fetchDocument(), "get", PACKAGE, "200");

      expect(validate({})).toBe(false);
    });
  });

  it.each([
    { method: "post", path: PLAYS, headers: ["idempotency-key", "x-expected-game-revision"] },
    { method: "put", path: PLAY, headers: ["idempotency-key", "if-match"] },
  ])("requires the headers of $method $path", async ({ method, path, headers }) => {
    const operation = (await fetchDocument()).paths[path]?.[method];

    const required = (operation?.parameters ?? [])
      .filter((parameter) => parameter.in === "header" && parameter.required === true)
      .map((parameter) => parameter.name.toLowerCase());

    expect(sorted(required)).toStrictEqual(sorted(headers));
  });

  it.each([
    { method: "post", path: PLAYS, status: "201" },
    { method: "put", path: PLAY, status: "200" },
  ])("describes the revision headers of the $status of $method $path", async (target) => {
    const operation = (await fetchDocument()).paths[target.path]?.[target.method];
    const response = operation?.responses[target.status] as ResponseWithHeaders | undefined;

    expect(Object.keys(response?.headers ?? {}).map((name) => name.toLowerCase())).toStrictEqual(
      expect.arrayContaining(["x-game-revision", "x-projection-game-revision"]),
    );
  });

  describe("the game snapshot operation", () => {
    it("requires the gameId path parameter", async () => {
      const operation = (await fetchDocument()).paths[SNAPSHOT]?.["get"];

      expect(operation?.parameters).toStrictEqual([
        expect.objectContaining({ name: "gameId", in: "path", required: true }),
      ]);
    });

    it("matches the real 200 response, with plays recorded", async () => {
      const validate = responseSchema(await fetchDocument(), "get", SNAPSHOT, "200");
      for (const play of referenceGameBeforeCorrection) {
        await send("POST", `/games/${gameId}/plays`, play);
      }

      const response = await fetch(`${baseUrl()}/games/${gameId}/snapshot`);

      expect(response.status).toBe(200);
      expect(validate(await response.json())).toBe(true);
    });

    it("matches the real 404 response for an unknown game", async () => {
      const validate = responseSchema(await fetchDocument(), "get", SNAPSHOT, "404");
      const response = await fetch(`${baseUrl()}/games/unknown-game/snapshot`);

      expect(response.status).toBe(404);
      expect(validate(await response.json())).toBe(true);
    });

    it("describes the snapshot rather than any object", async () => {
      const validate = responseSchema(await fetchDocument(), "get", SNAPSHOT, "200");

      expect(validate({})).toBe(false);
    });
  });

  describe("the game changes operation", () => {
    const readCursor = async (): Promise<string> =>
      (
        (await (await fetch(`${baseUrl()}/games/${gameId}/snapshot`)).json()) as {
          readonly cursor: string;
        }
      ).cursor;

    it("requires the gameId path and the after query parameters", async () => {
      const operation = (await fetchDocument()).paths[CHANGES]?.["get"];

      expect(operation?.parameters).toStrictEqual([
        expect.objectContaining({ name: "gameId", in: "path", required: true }),
        expect.objectContaining({ name: "after", in: "query", required: true }),
      ]);
    });

    it("matches the real 200 response, with changes after the cursor", async () => {
      const validate = responseSchema(await fetchDocument(), "get", CHANGES, "200");
      const cursor = await readCursor();
      for (const play of referenceGameBeforeCorrection) {
        await send("POST", `/games/${gameId}/plays`, play);
      }

      const response = await fetch(
        `${baseUrl()}/games/${gameId}/changes?after=${encodeURIComponent(cursor)}`,
      );
      const body: unknown = await response.json();

      expect(response.status).toBe(200);
      expect(validate(body)).toBe(true);
      expect(body).toMatchObject({ changes: expect.arrayContaining([expect.anything()]) });
    });

    it("matches the real 400 response for a cursor that is not ours", async () => {
      const validate = responseSchema(await fetchDocument(), "get", CHANGES, "400");
      const response = await fetch(`${baseUrl()}/games/${gameId}/changes?after=nope`);

      expect(response.status).toBe(400);
      expect(validate(await response.json())).toBe(true);
    });

    it("matches the real 404 response for an unknown game", async () => {
      const validate = responseSchema(await fetchDocument(), "get", CHANGES, "404");
      const cursor = Buffer.from(
        JSON.stringify({ gameId: "unknown-game", gameRevision: 0 }),
      ).toString("base64url");
      const response = await fetch(
        `${baseUrl()}/games/unknown-game/changes?after=${encodeURIComponent(cursor)}`,
      );

      expect(response.status).toBe(404);
      expect(validate(await response.json())).toBe(true);
    });

    it("matches the real 410 response for a cursor ahead of the server", async () => {
      const validate = responseSchema(await fetchDocument(), "get", CHANGES, "410");
      const cursor = Buffer.from(JSON.stringify({ gameId, gameRevision: 99 })).toString(
        "base64url",
      );

      const response = await fetch(
        `${baseUrl()}/games/${gameId}/changes?after=${encodeURIComponent(cursor)}`,
      );

      expect(response.status).toBe(410);
      expect(validate(await response.json())).toBe(true);
    });

    it("describes the changes rather than any object", async () => {
      const validate = responseSchema(await fetchDocument(), "get", CHANGES, "200");

      expect(validate({})).toBe(false);
    });
  });

  it("requires the expected play revision in If-Match on a correction", async () => {
    const operation = (await fetchDocument()).paths[PLAY]?.["put"];

    expect(
      operation?.parameters?.filter(
        (parameter) => parameter.in === "header" && parameter.name.toLowerCase() === "if-match",
      ),
    ).toStrictEqual([expect.objectContaining({ required: true })]);
  });

  describe("the create body schema agrees with the shared contract", () => {
    it.each(bodySamples)("on $name", async ({ body }) => {
      const validate = schemaAt(
        await fetchDocument(),
        "paths",
        PLAYS,
        "post",
        "requestBody",
        "content",
        JSON_MEDIA_TYPE,
        "schema",
      );

      expect(validate(body)).toBe(parsePlayRevision(body).ok);
    });
  });

  describe("the correction body schema agrees with the shared contract", () => {
    it.each(correctionSamples)("on $name", async ({ body }) => {
      const validate = schemaAt(
        await fetchDocument(),
        "paths",
        PLAY,
        "put",
        "requestBody",
        "content",
        JSON_MEDIA_TYPE,
        "schema",
      );

      expect(validate(body)).toBe(parsePlayCorrection(body).ok);
    });
  });

  describe("documented success responses match real ones", () => {
    it("201 on every create of the reference game, uncertain plays included", async () => {
      const validate = responseSchema(await fetchDocument(), "post", PLAYS, "201");

      for (const play of referenceGameBeforeCorrection) {
        const response = await send("POST", `/games/${gameId}/plays`, play);

        expect(response.status).toBe(201);
        expect(validate(await response.json())).toBe(true);
      }
    });

    it("200 on a correction", async () => {
      const validate = responseSchema(await fetchDocument(), "put", PLAY, "200");
      for (const play of referenceGameBeforeCorrection) {
        await send("POST", `/games/${gameId}/plays`, play);
      }

      const response = await send(
        "PUT",
        `/games/${gameId}/plays/ref-play-6`,
        { play: play6Revision2, reason: "Wrong yardage" },
        { "if-match": '"1"' },
      );

      expect(response.status).toBe(200);
      expect(validate(await response.json())).toBe(true);
    });

    it("describes the projection rather than any object", async () => {
      const validate = responseSchema(await fetchDocument(), "post", PLAYS, "201");

      expect(validate({})).toBe(false);
    });
  });

  describe("documented error responses match real ones", () => {
    it("400 on create", async () => {
      const validate = responseSchema(await fetchDocument(), "post", PLAYS, "400");
      const response = await send("POST", `/games/${gameId}/plays`, { ...play1, orderKey: "" });

      expect(response.status).toBe(400);
      expect(validate(await response.json())).toBe(true);
    });

    it("404 on create for an unknown game", async () => {
      const validate = responseSchema(await fetchDocument(), "post", PLAYS, "404");
      const response = await send("POST", "/games/unknown-game/plays", {
        ...play1,
        gameId: "unknown-game",
      });

      expect(response.status).toBe(404);
      expect(validate(await response.json())).toBe(true);
    });

    it("409 on a stale correction", async () => {
      const validate = responseSchema(await fetchDocument(), "put", PLAY, "409");
      for (const play of referenceGameBeforeCorrection) {
        await send("POST", `/games/${gameId}/plays`, play);
      }
      const correction = { play: play6Revision2, reason: "Wrong yardage" };
      await send("PUT", `/games/${gameId}/plays/ref-play-6`, correction, { "if-match": '"1"' });

      const response = await send("PUT", `/games/${gameId}/plays/ref-play-6`, correction, {
        "if-match": '"1"',
      });

      expect(response.status).toBe(409);
      expect(validate(await response.json())).toBe(true);
    });

    it("409 on a create at a stale game revision", async () => {
      const validate = responseSchema(await fetchDocument(), "post", PLAYS, "409");
      const response = await send("POST", `/games/${gameId}/plays`, play1, {
        "x-expected-game-revision": "0",
      });

      expect(response.status).toBe(409);
      expect(validate(await response.json())).toBe(true);
    });

    it("422 on a create that reuses an Idempotency-Key", async () => {
      const validate = responseSchema(await fetchDocument(), "post", PLAYS, "422");
      const reused = { "idempotency-key": "key-reused" };
      await send("POST", `/games/${gameId}/plays`, play1, reused);

      const response = await send(
        "POST",
        `/games/${gameId}/plays`,
        { ...play1, orderKey: "z" },
        reused,
      );

      expect(response.status).toBe(422);
      expect(validate(await response.json())).toBe(true);
    });

    it("422 on a correction that reuses an Idempotency-Key", async () => {
      const validate = responseSchema(await fetchDocument(), "put", PLAY, "422");
      for (const play of referenceGameBeforeCorrection) {
        await send("POST", `/games/${gameId}/plays`, play);
      }
      const options = { "if-match": '"1"', "idempotency-key": "key-reused" };
      await send(
        "PUT",
        `/games/${gameId}/plays/ref-play-6`,
        { play: play6Revision2, reason: "A" },
        options,
      );

      const response = await send(
        "PUT",
        `/games/${gameId}/plays/ref-play-6`,
        { play: play6Revision2, reason: "B" },
        options,
      );

      expect(response.status).toBe(422);
      expect(validate(await response.json())).toBe(true);
    });

    it("428 on a correction without If-Match", async () => {
      const validate = responseSchema(await fetchDocument(), "put", PLAY, "428");
      const response = await send("PUT", `/games/${gameId}/plays/ref-play-6`, {
        play: play6Revision2,
        reason: "Wrong yardage",
      });

      expect(response.status).toBe(428);
      expect(validate(await response.json())).toBe(true);
    });
  });
});

describeWithDatabase("GET /docs", (databaseUrl) => {
  const baseUrl = serveWithPreparedGame(databaseUrl, preparedGame);

  it("serves an API reference page that loads the OpenAPI document", async () => {
    const response = await fetch(`${baseUrl()}/docs`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^text\/html\b/);
    expect(await response.text()).toContain("/openapi.json");
  });

  it("loads its scripts from the API itself, never from another host", async () => {
    const page = await (await fetch(`${baseUrl()}/docs`)).text();
    const sources = [...page.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map(([, src]) => src ?? "");

    expect(sources.length).toBeGreaterThan(0);
    expect(page).not.toMatch(/<script[^>]*>[^<]*https?:\/\//);
    for (const src of sources) {
      expect(src).toMatch(/^\/(?!\/)/);
      const script = await fetch(`${baseUrl()}${src}`);
      expect(script.status).toBe(200);
      expect(script.headers.get("content-type")).toMatch(/^(text|application)\/javascript\b/);
      expect((await script.text()).length).toBeGreaterThan(0);
    }
  });
});
