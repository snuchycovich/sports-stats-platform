import type { PlayRevision } from "@stats/domain";
import type { CaptureService } from "./capture-service";
import type { CaptureStore } from "./dexie-capture-service";
import { loadGame } from "./game-package/load-game";
import type { GamePackageSource, LoadedGame } from "./game-package/load-game";
import type { CaptureClosure } from "./types/capture-screen-props";

export type RestoredCapture = {
  readonly game: LoadedGame;
  readonly captureService?: CaptureService;
  /** The plays committed locally, so the screen opens with them. */
  readonly initialPlays: readonly PlayRevision[];
  readonly closure?: CaptureClosure;
};

const unavailable: RestoredCapture = { game: { kind: "unavailable" }, initialPlays: [] };

/**
 * Opens the capture of a game from the local database. A game that is not prepared locally is
 * loaded from the source and prepared first; one that is keeps its stored package and plays.
 * Anything that cannot be read or written locally is reported as unavailable.
 * See docs/technical/synchronization.md, "Local-first flow".
 */
export const restoreCapture = async (
  openStore: () => Promise<CaptureStore>,
  source: GamePackageSource,
  gameId: string,
): Promise<RestoredCapture> => {
  try {
    const store = await openStore();
    const stored = await store.loadGamePackage(gameId);
    const game = await loadGame(
      stored === undefined ? source : { load: async () => ({ kind: "found", data: stored }) },
      gameId,
    );
    if (game.kind !== "ready") {
      return { game, initialPlays: [] };
    }
    if (stored === undefined) {
      await store.prepareGame({ setup: game.setup, gameRevision: game.gameRevision });
    }
    const captureService = await store.openCaptureService(gameId);
    if (captureService === undefined) {
      return unavailable;
    }
    const [initialPlays, output] = await Promise.all([
      captureService.listPlays(),
      captureService.getProjection(),
    ]);
    const closure: CaptureClosure = {
      closed: (await store.getCaptureStatus(gameId)) === "closed",
      getSummary: () => store.getUncertaintySummary(gameId),
      close: () => store.closeCapture(gameId),
    };
    return { game: { ...game, output }, captureService, initialPlays, closure };
  } catch {
    return unavailable;
  }
};
