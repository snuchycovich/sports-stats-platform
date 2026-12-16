import {
  Controller,
  Get,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
} from "@nestjs/common";
import { parseGamePackage } from "@stats/contracts";
import type { GamePackage } from "@stats/contracts";

/** Games the API starts with; tests override it, and `bootstrap` adds games from a file. */
const PREPARED_GAMES = "PREPARED_GAMES";

/**
 * The prepared games, kept in memory until games are stored on the server. Plays and game
 * packages read the same games through it.
 * See docs/technical/synchronization.md, "Local-first flow".
 */
@Injectable()
export class PreparedGames {
  private readonly games: GamePackage[];

  constructor(@Inject(PREPARED_GAMES) initial: readonly GamePackage[]) {
    this.games = [...initial];
  }

  /** Adds games, replacing a game already prepared with the same ID. */
  prepare(games: readonly GamePackage[]): void {
    for (const game of games) {
      const index = this.games.findIndex((stored) => stored.setup.gameId === game.setup.gameId);
      if (index === -1) {
        this.games.push(game);
      } else {
        this.games[index] = game;
      }
    }
  }

  find(gameId: string): GamePackage | undefined {
    return this.games.find((game) => game.setup.gameId === gameId);
  }
}

/** See docs/adr/ADR-007-resource-oriented-play-api.md, decision 1. */
@Controller("games/:gameId/package")
class GamePackagesController {
  constructor(@Inject(PreparedGames) private readonly games: PreparedGames) {}

  /** A stored package that breaks the contract is a server fault, never sent to a device. */
  @Get()
  download(@Param("gameId") gameId: string): GamePackage {
    const stored = this.games.find(gameId);
    if (stored === undefined) {
      throw new NotFoundException("The game is not prepared.");
    }
    const parsed = parseGamePackage(stored);
    if (!parsed.ok) {
      throw new Error(`Prepared game ${gameId} is invalid: ${JSON.stringify(parsed.issues)}`);
    }
    return parsed.value;
  }
}

@Module({
  controllers: [GamePackagesController],
  providers: [{ provide: PREPARED_GAMES, useValue: [] }, PreparedGames],
  exports: [PreparedGames],
})
export class GamePackagesModule {}
