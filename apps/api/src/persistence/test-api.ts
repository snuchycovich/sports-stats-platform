import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { GamePackage } from "@stats/contracts";
import { afterEach, beforeEach } from "vitest";
import { AppModule } from "../app";
import { createDrizzlePlayStore } from "./drizzle-play-store";
import type { OpenedPlayStore, PlayStore } from "./play-store";
import { PLAY_STORE } from "./persistence";
import { useTestDatabase } from "./test-database";

/**
 * Starts `AppModule` over a PostgreSQL schema of its own, with the game prepared in it, for
 * each test. Call it inside `describeWithDatabase`; it returns the base URL of the running API.
 * `wrapStore` lets a test put a wrapper around the real store, for example to lose a response.
 */
export const serveWithPreparedGame = (
  databaseUrl: string,
  game: GamePackage,
  wrapStore: (store: PlayStore) => PlayStore = (store) => store,
): (() => string) => {
  const admin = useTestDatabase(databaseUrl);
  let testCount = 0;
  let schema = "";
  let opened: OpenedPlayStore | undefined;
  let app: INestApplication | undefined;
  let baseUrl = "";

  beforeEach(async () => {
    testCount += 1;
    schema = `${admin.schema}_${testCount}`;
    await admin.pool().query(`CREATE SCHEMA "${schema}"`);
    opened = createDrizzlePlayStore({ url: databaseUrl, schema });
    await opened.store.migrate();
    await opened.store.prepareGame(game);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PLAY_STORE)
      .useValue(wrapStore(opened.store))
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, "127.0.0.1");
    const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    await app?.close();
    await opened?.close();
    await admin.pool().query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  });

  return () => baseUrl;
};
