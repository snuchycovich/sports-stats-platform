import { describe, expect, it, vi } from "vitest";
import { startSyncController } from "./sync-controller";
import type { RunOutcome } from "./sync-controller";

type Deferred = { readonly promise: Promise<void>; readonly resolve: () => void };

const deferred = (): Deferred => {
  let resolve = (): void => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

/** The window and the document, as event sources that a test can fire. */
const createEvents = () => {
  const windowTarget = new EventTarget();
  const documentTarget = Object.assign(new EventTarget(), {
    visibilityState: "visible" as DocumentVisibilityState,
  });
  return { window: windowTarget, document: documentTarget };
};

const settle = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("startSyncController", () => {
  it("runs a sync when the browser comes back online", async () => {
    const events = createEvents();
    const run = vi.fn<() => Promise<RunOutcome>>(async () => "complete");
    startSyncController({ run, events, onError: () => {} });

    events.window.dispatchEvent(new Event("online"));
    await settle();

    expect(run).toHaveBeenCalledTimes(1);
  });

  it("runs a sync when the document becomes visible, and not when it is hidden", async () => {
    const events = createEvents();
    const run = vi.fn<() => Promise<RunOutcome>>(async () => "complete");
    startSyncController({ run, events, onError: () => {} });

    events.document.visibilityState = "hidden";
    events.document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(run).not.toHaveBeenCalled();

    events.document.visibilityState = "visible";
    events.document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("runs a sync on an explicit retry and resolves when it has finished", async () => {
    const run = vi.fn<() => Promise<RunOutcome>>(async () => "complete");
    const controller = startSyncController({ run, events: createEvents(), onError: () => {} });

    await controller.retry();

    expect(run).toHaveBeenCalledTimes(1);
  });

  it("shares one active run between overlapping triggers, then starts exactly one follow-up and, once that has finished, a run for a new trigger", async () => {
    const events = createEvents();
    const first = deferred();
    const second = deferred();
    const run = vi
      .fn<() => Promise<RunOutcome>>()
      .mockImplementationOnce(async () => {
        await first.promise;
        return "complete";
      })
      .mockImplementationOnce(async () => {
        await second.promise;
        return "complete";
      })
      .mockResolvedValue("complete");
    const controller = startSyncController({ run, events, onError: () => {} });

    events.window.dispatchEvent(new Event("online"));
    events.document.dispatchEvent(new Event("visibilitychange"));
    const retried = controller.retry();
    const retriedAgain = controller.retry();
    await settle();

    expect(run).toHaveBeenCalledTimes(1);
    expect(retriedAgain).toStrictEqual(retried);

    first.resolve();
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    await settle();
    expect(run).toHaveBeenCalledTimes(2);

    second.resolve();
    await settle();
    expect(run).toHaveBeenCalledTimes(2);
    await controller.retry();
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("stops listening when it is stopped", async () => {
    const events = createEvents();
    const run = vi.fn<() => Promise<RunOutcome>>(async () => "complete");
    const controller = startSyncController({ run, events, onError: () => {} });

    controller.stop();
    events.window.dispatchEvent(new Event("online"));
    events.document.dispatchEvent(new Event("visibilitychange"));
    await settle();

    expect(run).not.toHaveBeenCalled();
  });

  it("reports an error of a run instead of dropping it, and can run again afterwards", async () => {
    const events = createEvents();
    const failure = new Error("The disk is full");
    const run = vi
      .fn<() => Promise<RunOutcome>>()
      .mockRejectedValueOnce(failure)
      .mockResolvedValue("complete");
    const onError = vi.fn<(error: unknown) => void>();
    const controller = startSyncController({ run, events, onError });

    events.window.dispatchEvent(new Event("online"));
    await settle();
    await controller.retry();

    expect(onError).toHaveBeenCalledExactlyOnceWith(failure);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
