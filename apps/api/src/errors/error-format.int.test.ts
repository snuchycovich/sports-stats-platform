import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
} from "@nestjs/common";
import type { INestApplication, Type } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { ContractIssue, ContractResult } from "@stats/contracts";
import type { PlayRevision } from "@stats/domain";
import { afterAll, beforeAll, describe, expect, expectTypeOf, it } from "vitest";
import { AppModule } from "../app";
import { ErrorFormatModule } from "./error-format";
import type { ApiErrorBody } from "./error-format";

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
};

const SECRET = "connection to postgres://admin:hunter2@db failed";

const failedResult: ContractResult<PlayRevision> = deepFreeze({
  ok: false,
  issues: [
    {
      path: ["orderKey"],
      code: "too_small",
      message: "Too small: expected string to have >=1 characters",
    },
    {
      path: ["observation", "segments", 0, "yards"],
      code: "invalid_type",
      message: "Invalid input: expected number, received string",
    },
  ],
});

const issuesOf = (result: ContractResult<PlayRevision>): readonly ContractIssue[] =>
  result.ok ? [] : result.issues;

const failedIssues = structuredClone(issuesOf(failedResult));

@Controller("probe")
class ProbeController {
  @Get("invalid-payload")
  invalidPayload(): ContractResult<PlayRevision> {
    return failedResult;
  }

  @Get("crash")
  crash(): never {
    throw new Error(SECRET);
  }

  @Get("forbidden")
  forbidden(): never {
    throw new ForbiddenException();
  }

  @Get("conflict")
  conflict(): never {
    throw new ConflictException("The play revision is stale.");
  }

  @Get("missing")
  missing(): never {
    throw new NotFoundException();
  }
}

/** Starts the modules on an ephemeral port for the enclosing suite and returns its base URL. */
const serve = (
  imports: readonly Type<unknown>[],
  controllers: readonly Type<unknown>[] = [],
): (() => string) => {
  let app: INestApplication | undefined;
  let baseUrl = "";

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [...imports],
      controllers: [...controllers],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, "127.0.0.1");
    const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await app?.close();
  });

  return () => baseUrl;
};

const errorBody = (code: string) => ({
  error: { code, message: expect.stringMatching(/.+/) },
});

describe("ApiErrorBody", () => {
  it("is a readonly error with a code, a message, and optional contract issues", () => {
    expectTypeOf<ApiErrorBody>().toEqualTypeOf<{
      readonly error: {
        readonly code: string;
        readonly message: string;
        readonly details?: readonly ContractIssue[];
      };
    }>();
  });
});

describe("ErrorFormatModule", () => {
  const baseUrl = serve([ErrorFormatModule], [ProbeController]);

  const get = async (path: string) => {
    const response = await fetch(`${baseUrl()}${path}`);
    return { response, body: await response.text() };
  };

  it("answers an unknown route with 404 not_found", async () => {
    const { response, body } = await get("/unknown-route");

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(JSON.parse(body)).toStrictEqual(errorBody("not_found"));
  });

  it("answers a failed ContractResult with 400 invalid_payload and its issues", async () => {
    const { response, body } = await get("/probe/invalid-payload");

    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(JSON.parse(body)).toStrictEqual({
      error: {
        code: "invalid_payload",
        message: expect.stringMatching(/.+/),
        details: failedIssues,
      },
    });
  });

  it("leaves the returned ContractResult unchanged", async () => {
    await get("/probe/invalid-payload");

    expect(issuesOf(failedResult)).toStrictEqual(failedIssues);
  });

  it("answers an unexpected Error with 500 internal_error without leaking it", async () => {
    const { response, body } = await get("/probe/crash");

    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(JSON.parse(body)).toStrictEqual(errorBody("internal_error"));
    expect(body).not.toContain("hunter2");
    expect(body).not.toContain(SECRET);
    expect(body).not.toMatch(/error-format\.int\.test|\bat\s+\S+\s+\(/);
    expect(body).not.toContain("stack");
  });

  it.each([
    { path: "/probe/forbidden", status: 403, code: "forbidden" },
    { path: "/probe/conflict", status: 409, code: "conflict" },
    { path: "/probe/missing", status: 404, code: "not_found" },
  ])(
    "keeps the status of a thrown HttpException ($status) with the code $code",
    async (expected) => {
      const { response, body } = await get(expected.path);

      expect(response.status).toBe(expected.status);
      expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
      expect(JSON.parse(body)).toStrictEqual(errorBody(expected.code));
    },
  );

  it.each(["/unknown-route", "/probe/invalid-payload", "/probe/crash", "/probe/conflict"])(
    "answers %s with the same error body on every request",
    async (path) => {
      const first = await get(path);
      const second = await get(path);

      expect(second.response.status).toBe(first.response.status);
      expect(second.body).toBe(first.body);
    },
  );
});

describe("AppModule", () => {
  const baseUrl = serve([AppModule]);

  it("formats errors with the error format", async () => {
    const response = await fetch(`${baseUrl()}/unknown-route`);

    expect(response.status).toBe(404);
    expect(await response.json()).toStrictEqual(errorBody("not_found"));
  });
});
