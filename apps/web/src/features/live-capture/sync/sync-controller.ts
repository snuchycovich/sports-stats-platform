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
};

export type SyncController = {
  /** Starts a run, or joins the active one, and resolves when it has finished. */
  readonly retry: () => Promise<void>;
  /** Removes the listeners; the controller starts no run afterwards. */
  readonly stop: () => void;
};

/**
 * Runs a sync of one game when the browser comes back online, when the document becomes
 * visible, and on an explicit retry, with one active run at a time. A trigger during a run joins
 * it and queues a single follow-up, however many triggers arrive; the follow-up starts only if
 * the run ended `"complete"`, so a transport failure, a revision gap, or a refusal is respected.
 * See docs/technical/synchronization.md, "Local-first flow".
 */
export const startSyncController = ({
  run,
  events,
  onError,
  onSettled = () => {},
}: SyncControllerOptions): SyncController => {
  let active: Promise<void> | undefined;
  let followUpQueued = false;

  const start = (): Promise<void> => {
    const current = run()
      .catch((error: unknown): RunOutcome => {
        onError(error);
        return "stopped";
      })
      .then((outcome) => {
        active = undefined;
        onSettled();
        const queued = followUpQueued;
        followUpQueued = false;
        if (outcome === "complete" && queued) {
          void start();
        }
      });
    active = current;
    return current;
  };

  const trigger = (): Promise<void> => {
    if (active === undefined) {
      return start();
    }
    followUpQueued = true;
    return active;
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
      events.window.removeEventListener("online", onOnline);
      events.document.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
};
