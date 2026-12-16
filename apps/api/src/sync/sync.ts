import { Controller, Get, Inject, Module, NotFoundException, Param, Query } from "@nestjs/common";
import { ENGINE_VERSION, calculateGame, findRuleset } from "@stats/domain";
import type { EngineOutput, EngineVersionReferences, PlayRevision } from "@stats/domain";
import { CursorExpiredException, InvalidCursorException } from "../errors/error-format";
import { PLAY_STORE, PersistenceModule } from "../persistence/persistence";
import type { PlayStore } from "../persistence/play-store";
import { decodeCursor, encodeCursor } from "./cursor";

/**
 * The authoritative state of a game, read from one database state. `cursor` is where a client
 * resumes reading changes. See docs/technical/synchronization.md.
 */
type GameSnapshotBody = {
  readonly gameId: string;
  readonly gameRevision: number;
  readonly cursor: string;
  readonly plays: readonly PlayRevision[];
  readonly projection: EngineOutput;
};

/**
 * What a client applies after `after`: one change per game revision, in that order. `nextCursor`
 * covers the last change returned, or is `after` when there is none. The projection metadata
 * lets a client tell whether its engine and rules still match the server's.
 */
type GameChangesBody = {
  readonly changes: readonly {
    readonly cursor: string;
    readonly gameRevision: number;
    readonly play: PlayRevision;
  }[];
  readonly nextCursor: string;
  readonly gameRevision: number;
  readonly projection: { readonly versions: EngineVersionReferences };
};

@Controller("games/:gameId")
class SyncController {
  constructor(@Inject(PLAY_STORE) private readonly store: PlayStore) {}

  @Get("snapshot")
  async snapshot(@Param("gameId") gameId: string): Promise<GameSnapshotBody> {
    const snapshot = await this.store.snapshot(gameId);
    if (snapshot === undefined) {
      throw new NotFoundException("The game is not prepared.");
    }
    const { gamePackage, plays } = snapshot;
    const { setup, gameRevision } = gamePackage;
    const ruleset = findRuleset(setup.versions.ruleset);
    if (ruleset === undefined) {
      throw new Error(`Game ${gameId} uses unknown ruleset ${setup.versions.ruleset}`);
    }
    return {
      gameId,
      gameRevision,
      cursor: encodeCursor(gameId, gameRevision),
      plays,
      projection: calculateGame({ setup, plays }, ruleset),
    };
  }

  @Get("changes")
  async changes(
    @Param("gameId") gameId: string,
    @Query("after") after: unknown,
  ): Promise<GameChangesBody> {
    const afterRevision = typeof after === "string" ? decodeCursor(after, gameId) : undefined;
    if (typeof after !== "string" || afterRevision === undefined) {
      throw new InvalidCursorException();
    }
    const result = await this.store.changesAfter(gameId, afterRevision);
    if (result === undefined) {
      throw new NotFoundException("The game is not prepared.");
    }
    if (result.kind === "expired") {
      throw new CursorExpiredException(
        `/games/${gameId}/snapshot`,
        result.gamePackage.gameRevision,
      );
    }
    const { setup, gameRevision } = result.gamePackage;
    const changes = result.changes.map((change) => ({
      cursor: encodeCursor(gameId, change.gameRevision),
      gameRevision: change.gameRevision,
      play: change.play,
    }));
    return {
      changes,
      nextCursor: changes.at(-1)?.cursor ?? after,
      gameRevision,
      projection: { versions: { ...setup.versions, engine: ENGINE_VERSION } },
    };
  }
}

@Module({ imports: [PersistenceModule], controllers: [SyncController] })
export class SyncModule {}
