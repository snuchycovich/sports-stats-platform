import type { PlayRevision } from "@stats/domain";
import type { CaptureService } from "../capture-service";
import type { LoadedGame } from "../game-package/load-game";

export type CaptureScreenProps = {
  readonly game: LoadedGame;
  readonly captureService?: CaptureService;
  /** The plays already committed locally when the screen opens, in capture order. */
  readonly initialPlays?: readonly PlayRevision[];
};
