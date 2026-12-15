import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { Validator } from "@seriousme/openapi-schema-validator";
import { parsePlayRevision } from "@stats/contracts";
import type { GamePackage } from "@stats/contracts";
import type { PlayRevision } from "@stats/domain";
import {
  referenceGameAfterCorrection,
  referenceGameBeforeCorrection,
  referenceGameRevisions,
  referenceGameSetup,
} from "@stats/test-fixtures";
import { Ajv2020 } from "ajv/dist/2020";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppModule } from "../app";

/** Games the in-memory repository starts with, as a device would download them. */
const PREPARED_GAMES = "PREPARED_GAMES";

const preparedGame: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };
const { gameId } = referenceGameSetup;

const PLAYS = "/games/{gameId}/plays";
const PLAY = "/games/{gameId}/plays/{playId}";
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
  { method: "post", path: PLAYS, statuses: ["201", "400", "404"] },
  { method: "put", path: PLAY, statuses: ["200", "400", "404", "409", "428"] },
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

/** Starts `AppModule` with the prepared game for each test and returns its base URL. */
const serveWithPreparedGame = (): (() => string) => {
  let app: INestApplication | undefined;
  let baseUrl = "";

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PREPARED_GAMES)
      .useValue([preparedGame])
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, "127.0.0.1");
    const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    await app?.close();
  });

  return () => baseUrl;
};

describe("GET /openapi.json", () => {
  const baseUrl = serveWithPreparedGame();

  const fetchDocument = async (): Promise<OpenApiDocument> => {
    const response = await fetch(`${baseUrl()}/openapi.json`);
    if (response.status !== 200) {
      throw new Error(`GET /openapi.json answered ${response.status}`);
    }
    return (await response.json()) as OpenApiDocument;
  };

  const send = (method: string, path: string, body: unknown, headers = {}) =>
    fetch(`${baseUrl()}${path}`, {
      method,
      headers: { "content-type": JSON_MEDIA_TYPE, ...headers },
      body: JSON.stringify(body),
    });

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

describe("GET /docs", () => {
  const baseUrl = serveWithPreparedGame();

  it("serves an API reference page that loads the OpenAPI document", async () => {
    const response = await fetch(`${baseUrl()}/docs`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^text\/html\b/);
    expect(await response.text()).toContain("/openapi.json");
  });
});
