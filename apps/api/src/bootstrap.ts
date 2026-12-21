import type { Server } from "node:http";
import { Inject, Injectable } from "@nestjs/common";
import type {
  BeforeApplicationShutdown,
  INestApplication,
  LogLevel as NestLogLevel,
  OnApplicationShutdown,
  Type,
} from "@nestjs/common";
import { HttpAdapterHost, NestFactory } from "@nestjs/core";
import type { ContractIssue } from "@stats/contracts";
import { AppModule } from "./app";
import { loadConfig } from "./config/config";
import { loadPreparedGames } from "./game-packages/prepared-games-file";
import { DATABASE_SETTINGS, PLAY_STORE } from "./persistence/persistence";
import type { DatabaseSettings } from "./persistence/persistence";
import type { PlayStore } from "./persistence/play-store";
import type { ApiConfig } from "./config/config";

/** Result of starting the API: a listening app, or the configuration issues that prevented it. */
export type BootstrapResult =
  | { readonly ok: true; readonly app: INestApplication; readonly url: string }
  | { readonly ok: false; readonly issues: readonly ContractIssue[] };

const SHUTDOWN_TIMEOUT_MS = Symbol("SHUTDOWN_TIMEOUT_MS");

const NEST_LOG_LEVELS: Readonly<Record<ApiConfig["logLevel"], readonly NestLogLevel[]>> = {
  fatal: ["fatal"],
  error: ["fatal", "error"],
  warn: ["fatal", "error", "warn"],
  info: ["fatal", "error", "warn", "log"],
  debug: ["fatal", "error", "warn", "log", "debug"],
  trace: ["fatal", "error", "warn", "log", "debug", "verbose"],
};

/**
 * Lets in-flight requests finish when the app closes, then force-closes the connections still
 * open after the shutdown timeout.
 */
@Injectable()
class GracefulShutdown implements BeforeApplicationShutdown, OnApplicationShutdown {
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    @Inject(SHUTDOWN_TIMEOUT_MS) private readonly shutdownTimeoutMs: number,
  ) {}

  beforeApplicationShutdown(): void {
    const server: Server = this.adapterHost.httpAdapter.getHttpServer();
    this.timer = setTimeout(() => server.closeAllConnections(), this.shutdownTimeoutMs);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearTimeout(this.timer);
  }
}

/** Starts the API from the given environment variables; it never reads `process.env` itself. */
export const bootstrap = async (
  env: Record<string, string | undefined>,
  rootModule: Type<unknown> = AppModule,
): Promise<BootstrapResult> => {
  const config = loadConfig(env);
  if (!config.ok) {
    return { ok: false, issues: config.issues };
  }
  const preparedGames = await loadPreparedGames(env);
  if (!preparedGames.ok) {
    return { ok: false, issues: preparedGames.issues };
  }
  const { host, port, logLevel, shutdownTimeoutMs } = config.value;
  const databaseUrl = env["DATABASE_URL"];
  const database: DatabaseSettings | undefined =
    databaseUrl === undefined
      ? undefined
      : { url: databaseUrl, schema: env["DATABASE_SCHEMA"] ?? "public" };
  const app = await NestFactory.create(
    {
      module: class BootstrapModule {},
      global: true,
      imports: [rootModule],
      providers: [
        { provide: SHUTDOWN_TIMEOUT_MS, useValue: shutdownTimeoutMs },
        { provide: DATABASE_SETTINGS, useValue: database },
        GracefulShutdown,
      ],
      exports: [DATABASE_SETTINGS],
    },
    { logger: [...NEST_LOG_LEVELS[logLevel]] },
  );
  if (database !== undefined) {
    const store = app.get<PlayStore>(PLAY_STORE);
    await store.migrate();
    for (const game of preparedGames.value) {
      await store.prepareGame(game);
    }
  }
  await app.listen(port, host);
  return { ok: true, app, url: `http://${host}:${port}` };
};
