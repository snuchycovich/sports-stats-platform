import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { INestApplication, Type } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { SUPPORTED_PAYLOAD_VERSIONS } from "@stats/contracts";
import { ENGINE_VERSION } from "@stats/domain";
import type { PlayRevision } from "@stats/domain";
import { afterAll, beforeAll, describe, expect, expectTypeOf, it } from "vitest";
import { AppModule } from "../app";
import { HealthModule } from "./health";

/** Starts the module on an ephemeral port for the enclosing suite and returns its base URL. */
const serve = (module: Type<unknown>): (() => string) => {
  let app: INestApplication | undefined;
  let baseUrl = "";

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [module] }).compile();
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

const expectedBody = { status: "ok", engineVersion: ENGINE_VERSION, payloadVersions: [1] };

describe("SUPPORTED_PAYLOAD_VERSIONS", () => {
  it("lists the play payload versions the contracts can parse", () => {
    expectTypeOf(SUPPORTED_PAYLOAD_VERSIONS).toEqualTypeOf<
      readonly PlayRevision["payloadVersion"][]
    >();
    expect(SUPPORTED_PAYLOAD_VERSIONS).toStrictEqual([1]);
  });
});

describe("HealthModule", () => {
  const baseUrl = serve(HealthModule);

  it("answers GET /health with 200 and the versions from the shared packages", async () => {
    const response = await fetch(`${baseUrl()}/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual(expectedBody);
  });

  it("answers with JSON", async () => {
    const response = await fetch(`${baseUrl()}/health`);

    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
  });

  it("answers the same body on every request", async () => {
    const first = await (await fetch(`${baseUrl()}/health`)).text();
    const second = await (await fetch(`${baseUrl()}/health`)).text();

    expect(second).toBe(first);
  });
});

describe("AppModule", () => {
  const baseUrl = serve(AppModule);

  it("serves GET /health", async () => {
    const response = await fetch(`${baseUrl()}/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual(expectedBody);
  });

  it("rejects POST /health in the API error format", async () => {
    const response = await fetch(`${baseUrl()}/health`, { method: "POST" });

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(await response.json()).toStrictEqual({
      error: { code: "not_found", message: expect.stringMatching(/.+/) },
    });
  });
});
