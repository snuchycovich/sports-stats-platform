import { Controller, Get, Inject, Module, NotFoundException, Param } from "@nestjs/common";
import { parseGamePackage } from "@stats/contracts";
import type { GamePackage } from "@stats/contracts";
import { PLAY_STORE, PersistenceModule } from "../persistence/persistence";
import type { PlayStore } from "../persistence/play-store";

/** See docs/adr/ADR-007-resource-oriented-play-api.md, decision 1. */
@Controller("games/:gameId/package")
class GamePackagesController {
  constructor(@Inject(PLAY_STORE) private readonly store: PlayStore) {}

  /** A stored package that breaks the contract is a server fault, never sent to a device. */
  @Get()
  async download(@Param("gameId") gameId: string): Promise<GamePackage> {
    const stored = await this.store.loadGamePackage(gameId);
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
  imports: [PersistenceModule],
  controllers: [GamePackagesController],
})
export class GamePackagesModule {}
