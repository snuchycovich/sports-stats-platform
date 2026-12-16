import { Inject, Injectable, Module, Optional } from "@nestjs/common";
import type { OnApplicationShutdown } from "@nestjs/common";
import { createDrizzlePlayStore } from "./drizzle-play-store";
import type { OpenedPlayStore, PlayStore } from "./play-store";

/** The `PlayStore` that games and plays are read from and written to. */
export const PLAY_STORE = "PLAY_STORE";

/** Where the default store connects; `bootstrap` provides it from the environment. */
export const DATABASE_SETTINGS = "DATABASE_SETTINGS";

export type DatabaseSettings = { readonly url: string; readonly schema: string };

const CONNECTION = Symbol("PLAY_STORE_CONNECTION");

/**
 * Opens the PostgreSQL store from the database settings, and closes it with the app. The
 * connection is made on the first query, so an app that never reads or writes a game needs no
 * database.
 */
@Injectable()
class PlayStoreConnection implements OnApplicationShutdown {
  readonly opened: OpenedPlayStore;

  constructor(@Optional() @Inject(DATABASE_SETTINGS) settings: DatabaseSettings | undefined) {
    this.opened = createDrizzlePlayStore(settings ?? { url: "", schema: "public" });
  }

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
