/** How a run ended; only a complete one may be followed by another. */
export type RunOutcome = "complete" | "stopped";

/** The window and the document, as the event sources of the triggers. */
export type SyncEvents = {
  readonly window: EventTarget;
  readonly document: EventTarget & { readonly visibilityState: DocumentVisibilityState };
};

type SyncControllerOptions = {
  /** One sync run of one game. */
  readonly run: () => Promise<RunOutcome>;
  readonly events: SyncEvents;
  /** Receives the error of a run that failed; a failed run never stops the controller. */
  readonly onError: (error: unknown) => void;
  /** Called after every run, however it ended, so that what it changed can be shown. */
  readonly onSettled?: () => void;
  /**
   * The game being synchronized. Controllers of the same game share one active run, so leaving
   * a game and opening it again cannot overlap runs. Without it, the controller is on its own.
   */
  readonly gameId?: string;
};

export type SyncController = {
  /** Starts a run, or joins the active one, and resolves when it has finished. */
  readonly retry: () => Promise<void>;
  /** Removes the listeners and drops what it queued; a run already in flight finishes. */
  readonly stop: () => void;
};

/** What a controller lends to the run it starts: how to run, and where to report. */
type Owner = {
  readonly run: () => Promise<RunOutcome>;
  readonly onError: (error: unknown) => void;
  readonly onSettled: () => void;
  readonly isStopped: () => boolean;
};

/** The runs of one game: the active one, and the follow-up that a trigger queued behind it. */
type GameRuns = { active?: Promise<void>; followUp?: Owner };

const gamesInProgress = new Map<string, GameRuns>();

const runsOf = (gameId: string | undefined): GameRuns => {
  if (gameId === undefined) {
    return {};
  }
  const known = gamesInProgress.get(gameId);
  if (known !== undefined) {
    return known;
  }
  const created: GameRuns = {};
  gamesInProgress.set(gameId, created);
  return created;
};

const startRun = (runs: GameRuns, owner: Owner): Promise<void> => {
  const current = owner
    .run()
    .catch((error: unknown): RunOutcome => {
      owner.onError(error);
      return "stopped";
    })
    .then((outcome) => {
      delete runs.active;
      if (!owner.isStopped()) {
        owner.onSettled();
      }
      const queued = runs.followUp;
      delete runs.followUp;
      if (outcome === "complete" && queued !== undefined) {
        void startRun(runs, queued);
      }
    });
  runs.active = current;
  return current;
};

/**
 * Runs a sync of one game when the browser comes back online, when the document becomes
 * visible, and on an explicit retry, with one active run per game. A trigger during a run joins
 * it and queues a single follow-up, however many triggers arrive; the follow-up starts only if
 * the run ended `"complete"`, so a transport failure, a revision gap, or a refusal is respected.
 * See docs/technical/synchronization.md, "Local-first flow".
 */
export const startSyncController = ({
  run,
  events,
  onError,
  onSettled = () => {},
  gameId,
}: SyncControllerOptions): SyncController => {
  const runs = runsOf(gameId);
  let stopped = false;
  const owner: Owner = { run, onError, onSettled, isStopped: () => stopped };

  const trigger = (): Promise<void> => {
    if (stopped) {
      return Promise.resolve();
    }
    if (runs.active === undefined) {
      return startRun(runs, owner);
    }
    runs.followUp = owner;
    return runs.active;
  };

  const onOnline = (): void => {
    void trigger();
  };
  const onVisibilityChange = (): void => {
    if (events.document.visibilityState === "visible") {
      void trigger();
    }
  };
  events.window.addEventListener("online", onOnline);
  events.document.addEventListener("visibilitychange", onVisibilityChange);

  return {
    retry: trigger,
    stop: () => {
      stopped = true;
      if (runs.followUp === owner) {
        delete runs.followUp;
      }
      events.window.removeEventListener("online", onOnline);
      events.document.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
};
