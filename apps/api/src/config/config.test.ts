import type { ContractIssue, ContractResult } from "@stats/contracts";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { loadConfig } from "./config";
import type { ApiConfig } from "./config";

type Env = Record<string, string | undefined>;

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
};

const load = (env: Env) => loadConfig(deepFreeze(env));

const issueAt = (...path: readonly (string | number)[]) => ({
  path,
  code: expect.stringMatching(/.+/),
  message: expect.stringMatching(/.+/),
});

const pathOf = (issue: ContractIssue): string => JSON.stringify(issue.path);

const pathsOf = (result: ContractResult<ApiConfig>): readonly string[] =>
  result.ok ? [] : result.issues.map(pathOf);

const defaults: ApiConfig = {
  host: "0.0.0.0",
  port: 3000,
  logLevel: "info",
  shutdownTimeoutMs: 10_000,
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("loadConfig", () => {
  it("reads an environment record into a readonly ApiConfig", () => {
    expectTypeOf(loadConfig).parameters.toEqualTypeOf<[env: Env]>();
    expectTypeOf(loadConfig).returns.toEqualTypeOf<ContractResult<ApiConfig>>();
    expectTypeOf<keyof ApiConfig>().toEqualTypeOf<
      "host" | "port" | "logLevel" | "shutdownTimeoutMs"
    >();
    expectTypeOf<ApiConfig>().toEqualTypeOf<Readonly<ApiConfig>>();
    expectTypeOf<ApiConfig["host"]>().toEqualTypeOf<string>();
    expectTypeOf<ApiConfig["port"]>().toEqualTypeOf<number>();
    expectTypeOf<ApiConfig["shutdownTimeoutMs"]>().toEqualTypeOf<number>();
    expectTypeOf<"info">().toExtend<ApiConfig["logLevel"]>();
    expectTypeOf<string>().not.toExtend<ApiConfig["logLevel"]>();
  });

  describe("defaults", () => {
    it("applies every default to an empty environment", () => {
      expect(load({})).toStrictEqual({ ok: true, value: defaults });
    });

    it("treats variables set to undefined as absent", () => {
      expect(
        load({
          HOST: undefined,
          PORT: undefined,
          LOG_LEVEL: undefined,
          SHUTDOWN_TIMEOUT_MS: undefined,
        }),
      ).toStrictEqual({ ok: true, value: defaults });
    });

    it("ignores unrelated variables", () => {
      expect(load({ PATH: "/usr/bin", NODE_ENV: "production" })).toStrictEqual({
        ok: true,
        value: defaults,
      });
    });
  });

  describe("overrides", () => {
    it("parses every variable, with integers as numbers", () => {
      expect(
        load({
          HOST: "127.0.0.1",
          PORT: "8080",
          LOG_LEVEL: "debug",
          SHUTDOWN_TIMEOUT_MS: "2500",
        }),
      ).toStrictEqual({
        ok: true,
        value: { host: "127.0.0.1", port: 8080, logLevel: "debug", shutdownTimeoutMs: 2500 },
      });
    });

    it.each([
      { name: "the lowest", value: "1", port: 1 },
      { name: "the highest", value: "65535", port: 65_535 },
    ])("accepts $name port", ({ value, port }) => {
      expect(load({ PORT: value })).toStrictEqual({ ok: true, value: { ...defaults, port } });
    });

    it("accepts a shutdown timeout of 0", () => {
      expect(load({ SHUTDOWN_TIMEOUT_MS: "0" })).toStrictEqual({
        ok: true,
        value: { ...defaults, shutdownTimeoutMs: 0 },
      });
    });
  });

  describe("invalid values", () => {
    it.each([
      { name: "not a number", value: "abc" },
      { name: "not an integer", value: "3.5" },
      { name: "zero", value: "0" },
      { name: "above 65535", value: "70000" },
    ])("reports a PORT that is $name", ({ value }) => {
      expect(load({ PORT: value })).toStrictEqual({ ok: false, issues: [issueAt("PORT")] });
    });

    it("reports an unknown LOG_LEVEL", () => {
      expect(load({ LOG_LEVEL: "loud" })).toStrictEqual({
        ok: false,
        issues: [issueAt("LOG_LEVEL")],
      });
    });

    it("reports a negative SHUTDOWN_TIMEOUT_MS", () => {
      expect(load({ SHUTDOWN_TIMEOUT_MS: "-1" })).toStrictEqual({
        ok: false,
        issues: [issueAt("SHUTDOWN_TIMEOUT_MS")],
      });
    });

    it.each([
      {
        name: "in ApiConfig order",
        env: { PORT: "abc", LOG_LEVEL: "loud", SHUTDOWN_TIMEOUT_MS: "-1" },
      },
      {
        name: "in reverse order",
        env: { SHUTDOWN_TIMEOUT_MS: "-1", LOG_LEVEL: "loud", PORT: "abc" },
      },
    ])("reports several problems together in a fixed order, given $name", ({ env }) => {
      expect(pathsOf(load(env))).toStrictEqual([
        '["PORT"]',
        '["LOG_LEVEL"]',
        '["SHUTDOWN_TIMEOUT_MS"]',
      ]);
    });
  });

  it("never reads process.env itself", () => {
    vi.stubEnv("HOST", "10.0.0.1");
    vi.stubEnv("PORT", "9999");
    vi.stubEnv("LOG_LEVEL", "loud");
    vi.stubEnv("SHUTDOWN_TIMEOUT_MS", "-1");

    expect(load({})).toStrictEqual({ ok: true, value: defaults });
  });

  it("is deterministic and returns JSON-safe values", () => {
    const env = { PORT: "8080", LOG_LEVEL: "debug" };
    const first = load(env);

    expect(load(env)).toStrictEqual(first);
    expect(JSON.parse(JSON.stringify(first))).toStrictEqual(first);
  });
});
