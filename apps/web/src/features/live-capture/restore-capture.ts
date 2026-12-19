import type { PlayRevision } from "@stats/domain";
import type { CaptureService } from "./capture-service";
import type { CaptureStore } from "./dexie-capture-service";
import { loadGame } from "./game-package/load-game";
import type { GamePackageSource, LoadedGame } from "./game-package/load-game";
import { syncOutbox } from "./sync/send-pending-commands";
import { startSyncController } from "./sync/sync-controller";
import { readSyncStatus } from "./sync/sync-status";
import type { SyncStatus } from "./sync/sync-status";
import type { SyncController, SyncEvents } from "./sync/sync-controller";
import type { CaptureClosure } from "./types/capture-screen-props";

/** What synchronization needs from the page: where the API is, how to call it, what triggers it. */
export type SyncDependencies = {
  readonly apiBaseUrl: string;
  readonly fetch: typeof fetch;
  readonly events: SyncEvents;
  readonly onError: (error: unknown) => void;
};

export type RestoredCapture = {
  readonly game: LoadedGame;
  readonly captureService?: CaptureService;
  /** The plays committed locally, so the screen opens with them. */
  readonly initialPlays: readonly PlayRevision[];
  readonly closure?: CaptureClosure;
  /**
   * Starts synchronizing this game: reconnection, foreground resume, and explicit retry send its
   * pending commands. The caller stops the handle when the game is left. It is available while
   * the game is open in live capture and in Review Mode.
   */
  readonly startSync?: (onSettled: () => void) => SyncController;
  /** The sync state of each play, and why a play conflicts; it follows the local database. */
  readonly readSyncStatus?: () => Promise<SyncStatus>;
  /** The sync state when the game was opened, so that the screen shows it from its first render. */
  readonly initialSyncStatus?: SyncStatus;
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
  sync?: SyncDependencies,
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
    const startSync =
      sync === undefined
        ? undefined
        : (onSettled: () => void) =>
            startSyncController({
              run: () =>
                syncOutbox({
                  store,
                  gameId,
                  apiBaseUrl: sync.apiBaseUrl,
                  fetch: sync.fetch,
                  onProgress: onSettled,
                }),
              events: sync.events,
              onError: sync.onError,
              onSettled,
              gameId,
            });
    return {
      game: { ...game, output },
      captureService,
      initialPlays,
      closure,
      ...(startSync === undefined
        ? {}
        : {
            startSync,
            readSyncStatus: () => readSyncStatus(store, gameId),
            initialSyncStatus: await readSyncStatus(store, gameId),
          }),
    };
  } catch {
    return unavailable;
  }
};
