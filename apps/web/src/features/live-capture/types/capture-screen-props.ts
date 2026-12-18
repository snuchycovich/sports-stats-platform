import type { PlayRevision, UncertaintySummary } from "@stats/domain";
import type { CaptureService } from "../capture-service";
import type { LoadedGame } from "../game-package/load-game";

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
  readonly sync?: { readonly retry: () => Promise<void> };
};
