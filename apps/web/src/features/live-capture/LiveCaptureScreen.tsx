import { GameContent } from "./components/GameContent";
import { labels } from "./labels";
import type { CaptureScreenProps } from "./types/capture-screen-props";

/**
 * Live Capture screen for a loaded game. Loading and service composition happen outside.
 * Every result shown is provisional until it is validated.
 */
export const LiveCaptureScreen = (props: CaptureScreenProps) => (
  <main className="mx-auto max-w-3xl space-y-4 p-4">
    <h1 className="text-2xl font-semibold">{labels.liveCapture}</h1>
    {props.sync !== undefined && (
      <button type="button" onClick={() => void props.sync?.retry()}>
        {labels.retrySync}
      </button>
    )}
    <GameContent {...props} />
  </main>
);
