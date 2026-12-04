import type { CaptureService } from "../capture-service";
import type { LoadedGame } from "../game-package/load-game";

export type CaptureScreenProps = {
  readonly game: LoadedGame;
  readonly captureService?: CaptureService;
};
