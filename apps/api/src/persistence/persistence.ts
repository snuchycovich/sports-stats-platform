import { Injectable, Module } from "@nestjs/common";
import type { OnApplicationShutdown } from "@nestjs/common";
import { createDrizzlePlayStore } from "./drizzle-play-store";
import type { OpenedPlayStore, PlayStore } from "./play-store";

/** The `PlayStore` that games and plays are read from and written to. */
export const PLAY_STORE = "PLAY_STORE";

const CONNECTION = Symbol("PLAY_STORE_CONNECTION");

/**
 * Opens the PostgreSQL store from `DATABASE_URL` and `DATABASE_SCHEMA`, and closes it with the
 * app. The connection is made on the first query, so an app that never reads or writes a game
 * needs no database.
 */
@Injectable()
class PlayStoreConnection implements OnApplicationShutdown {
  readonly opened: OpenedPlayStore = createDrizzlePlayStore({
    url: process.env["DATABASE_URL"] ?? "",
    schema: process.env["DATABASE_SCHEMA"] ?? "public",
  });

  async onApplicationShutdown(): Promise<void> {
    await this.opened.close();
  }
}

@Module({
  providers: [
    { provide: CONNECTION, useClass: PlayStoreConnection },
    {
      provide: PLAY_STORE,
      inject: [CONNECTION],
      useFactory: (connection: PlayStoreConnection): PlayStore => connection.opened.store,
    },
  ],
  exports: [PLAY_STORE],
})
export class PersistenceModule {}
