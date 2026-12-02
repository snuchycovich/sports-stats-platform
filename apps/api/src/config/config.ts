import type { ContractIssue, ContractResult } from "@stats/contracts";

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace"] as const;

type LogLevel = (typeof LOG_LEVELS)[number];

/**
 * Server settings read from environment variables, with failures reported as contract issues.
 * See docs/adr/ADR-003-runtime-schema-library.md, decision 3.
 */
export type ApiConfig = {
  readonly host: string;
  readonly port: number;
  readonly logLevel: LogLevel;
  readonly shutdownTimeoutMs: number;
};

type Setting<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issue: ContractIssue };

type Env = Record<string, string | undefined>;

const INTEGER = /^-?\d+$/;

const invalid = (name: string, code: string, message: string): Setting<never> => ({
  ok: false,
  issue: { path: [name], code, message },
});

const readInteger = (
  env: Env,
  name: string,
  fallback: number,
  min: number,
  max: number,
): Setting<number> => {
  const raw = env[name];
  if (raw === undefined) {
    return { ok: true, value: fallback };
  }
  if (!INTEGER.test(raw)) {
    return invalid(name, "invalid_type", `${name} must be an integer`);
  }
  const value = Number(raw);
  if (value < min) {
    return invalid(name, "too_small", `${name} must be at least ${min}`);
  }
  if (value > max) {
    return invalid(name, "too_big", `${name} must be at most ${max}`);
  }
  return { ok: true, value };
};

const isLogLevel = (value: string): value is LogLevel =>
  LOG_LEVELS.some((level) => level === value);

const readLogLevel = (env: Env): Setting<LogLevel> => {
  const raw = env["LOG_LEVEL"];
  if (raw === undefined) {
    return { ok: true, value: "info" };
  }
  return isLogLevel(raw)
    ? { ok: true, value: raw }
    : invalid("LOG_LEVEL", "invalid_value", `LOG_LEVEL must be one of ${LOG_LEVELS.join(", ")}`);
};

/** Reads the API settings from the given variables; it never reads `process.env` itself. */
export const loadConfig = (env: Env): ContractResult<ApiConfig> => {
  const port = readInteger(env, "PORT", 3000, 1, 65_535);
  const logLevel = readLogLevel(env);
  const shutdownTimeoutMs = readInteger(
    env,
    "SHUTDOWN_TIMEOUT_MS",
    10_000,
    0,
    Number.MAX_SAFE_INTEGER,
  );
  if (port.ok && logLevel.ok && shutdownTimeoutMs.ok) {
    return {
      ok: true,
      value: {
        host: env["HOST"] ?? "0.0.0.0",
        port: port.value,
        logLevel: logLevel.value,
        shutdownTimeoutMs: shutdownTimeoutMs.value,
      },
    };
  }
  const settings = [port, logLevel, shutdownTimeoutMs];
  return { ok: false, issues: settings.flatMap((setting) => (setting.ok ? [] : [setting.issue])) };
};
