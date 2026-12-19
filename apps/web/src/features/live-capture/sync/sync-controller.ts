/** How a run ended; only a complete one may be followed by another. */
export type RunOutcome = "complete" | "stopped";

/** The window and the document, as the event sources of the triggers. */
export type SyncEvents = {
  readonly window: EventTarget;
  readonly document: EventTarget & { readonly visibilityState: DocumentVisibilityState };
};

type SyncControllerOptions = {
  /** One sync run of one game. */
  readonly run: (onProgress: () => void) => Promise<RunOutcome>;
  readonly events: SyncEvents;
  /** Receives the error of a run that failed; a failed run never stops the controller. */
  readonly onError: (error: unknown) => void;
  /** Called as a run progresses and when it ends, even if another controller started it. */
  readonly onUpdate?: () => void;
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
  readonly run: SyncControllerOptions["run"];
  readonly onError: (error: unknown) => void;
};

/** The active run and the controllers requesting its single follow-up. */
type GameRuns = {
  active?: Promise<void>;
  readonly followUp: Set<Owner>;
  readonly listeners: Set<() => void>;
};

const gamesInProgress = new Map<string, GameRuns>();

const createRuns = (): GameRuns => ({ followUp: new Set(), listeners: new Set() });

const runsOf = (gameId: string | undefined): GameRuns => {
  if (gameId === undefined) {
    return createRuns();
  }
  const known = gamesInProgress.get(gameId);
  if (known !== undefined) {
    return known;
  }
  const created = createRuns();
  gamesInProgress.set(gameId, created);
  return created;
};

const startRun = (runs: GameRuns, owner: Owner): Promise<void> => {
  const notify = (): void => {
    for (const listener of runs.listeners) {
      listener();
    }
  };
  const current = owner
    .run(notify)
    .catch((error: unknown): RunOutcome => {
      owner.onError(error);
      return "stopped";
    })
    .then((outcome) => {
      notify();
      delete runs.active;
      const queued = [...runs.followUp].at(-1);
      runs.followUp.clear();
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
  onUpdate,
  gameId,
}: SyncControllerOptions): SyncController => {
  const runs = runsOf(gameId);
  let stopped = false;
  const owner: Owner = { run, onError };
  const listener = (): void => {
    onUpdate?.();
  };
  runs.listeners.add(listener);

  const trigger = (): Promise<void> => {
    if (stopped) {
      return Promise.resolve();
    }
    if (runs.active === undefined) {
      return startRun(runs, owner);
    }
    runs.followUp.delete(owner);
    runs.followUp.add(owner);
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
      runs.followUp.delete(owner);
      runs.listeners.delete(listener);
      events.window.removeEventListener("online", onOnline);
      events.document.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
};
