import { describe, expect, it, vi } from "vitest";
import { startSyncController } from "./sync-controller";
import type { RunOutcome } from "./sync-controller";

type Deferred = {
  readonly promise: Promise<RunOutcome>;
  readonly resolve: (o: RunOutcome) => void;
};

const deferred = (): Deferred => {
  let resolve: (outcome: RunOutcome) => void = () => {};
  const promise = new Promise<RunOutcome>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const createEvents = () => ({
  window: new EventTarget(),
  document: Object.assign(new EventTarget(), {
    visibilityState: "visible" as DocumentVisibilityState,
  }),
});

const settle = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 20));
};

describe("a controller that is stopped", () => {
  it("does not start the follow-up that was queued while its run was active", async () => {
    const events = createEvents();
    const active = deferred();
    const run = vi.fn<() => Promise<RunOutcome>>(() => active.promise);
    const controller = startSyncController({ run, events, onError: () => {} });

    events.window.dispatchEvent(new Event("online"));
    events.window.dispatchEvent(new Event("online"));
    controller.stop();
    active.resolve("complete");
    await settle();

    expect(run).toHaveBeenCalledTimes(1);
  });

  it("starts no run on an explicit retry", async () => {
    const run = vi.fn<() => Promise<RunOutcome>>(async () => "complete");
    const controller = startSyncController({ run, events: createEvents(), onError: () => {} });
    controller.stop();

    await controller.retry();

    expect(run).not.toHaveBeenCalled();
  });
});

describe("controllers of the same game", () => {
  const options = (run: () => Promise<RunOutcome>, gameId: string) => ({
    run,
    gameId,
    events: createEvents(),
    onError: () => {},
  });

  it("share one active run, so that leaving a game and opening it again cannot overlap runs", async () => {
    const active = deferred();
    let running = 0;
    let mostRunning = 0;
    const tracked = (inner: () => Promise<RunOutcome>) => async (): Promise<RunOutcome> => {
      running += 1;
      mostRunning = Math.max(mostRunning, running);
      try {
        return await inner();
      } finally {
        running -= 1;
      }
    };
    const first = vi.fn<() => Promise<RunOutcome>>(tracked(() => active.promise));
    const second = vi.fn<() => Promise<RunOutcome>>(tracked(async () => "complete"));
    const left = startSyncController(options(first, "game-1"));
    void left.retry();
    left.stop();
    const reopened = startSyncController(options(second, "game-1"));

    void reopened.retry();
    await settle();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    active.resolve("complete");
    await settle();

    expect(second).toHaveBeenCalledTimes(1);
    expect(mostRunning).toBe(1);
  });

  it("keeps a follow-up requested by a live controller when another requester stops", async () => {
    const active = deferred();
    const first = vi
      .fn<() => Promise<RunOutcome>>(async () => "complete")
      .mockReturnValueOnce(active.promise);
    const second = vi.fn<() => Promise<RunOutcome>>(async () => "complete");
    const live = startSyncController(options(first, "queued-follow-up"));
    const leaving = startSyncController(options(second, "queued-follow-up"));

    try {
      const current = live.retry();
      void live.retry();
      void leaving.retry();
      leaving.stop();
      active.resolve("complete");
      await current;

      expect(first).toHaveBeenCalledTimes(2);
      expect(second).not.toHaveBeenCalled();
    } finally {
      live.stop();
      leaving.stop();
    }
  });

  it("do not wait for the runs of another game", async () => {
    const active = deferred();
    const first = vi.fn<() => Promise<RunOutcome>>(() => active.promise);
    const second = vi.fn<() => Promise<RunOutcome>>(async () => "complete");
    const one = startSyncController(options(first, "game-1"));
    const other = startSyncController(options(second, "game-2"));

    void one.retry();
    await other.retry();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    active.resolve("complete");
    await settle();
  });
});
