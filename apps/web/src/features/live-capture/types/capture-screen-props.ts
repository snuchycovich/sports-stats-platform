import type { PlayRevision, UncertaintySummary } from "@stats/domain";
import type { CaptureService } from "../capture-service";
import type { LoadedGame } from "../game-package/load-game";
import type { SyncStatus } from "../sync/sync-status";

/** Ends live capture for the game on screen; see docs/use-cases.md, UC-06. */
export type CaptureClosure = {
  readonly closed: boolean;
  readonly getSummary: () => Promise<UncertaintySummary>;
  readonly close: () => Promise<{ readonly ok: boolean }>;
};

export type CaptureScreenProps = {
  readonly game: LoadedGame;
  readonly captureService?: CaptureService;
  /** The plays already committed locally when the screen opens, in capture order. */
  readonly initialPlays?: readonly PlayRevision[];
  /** Present when closing is supported; its absence hides the End capture action. */
  readonly closure?: CaptureClosure;
  /** Present while the game synchronizes; its absence hides the retry control. */
  readonly sync?: {
    readonly retry: () => Promise<void>;
    /** The sync state when the game was opened. */
    readonly initialStatus: SyncStatus;
    /** Reads the sync state of each play from the local database. */
    readonly readStatus: () => Promise<SyncStatus>;
    /** Calls the listener after every sync run; returns how to stop. */
    readonly subscribe: (listener: () => void) => () => void;
  };
};
