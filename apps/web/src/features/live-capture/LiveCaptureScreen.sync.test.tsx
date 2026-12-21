import { PROTOTYPE_RULESET, calculateGame } from "@stats/domain";
import type { PlayRevision } from "@stats/domain";
import { referenceGameBeforeCorrection, referenceGameSetup } from "@stats/test-fixtures";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInMemoryCaptureService } from "./capture-service";
import type { CaptureService } from "./capture-service";
import type { LoadedGame } from "./game-package/load-game";
import { LiveCaptureScreen } from "./LiveCaptureScreen";

const [firstPlay, secondPlay] = referenceGameBeforeCorrection;
if (firstPlay === undefined || secondPlay === undefined) {
  throw new Error("The fixture has fewer than two plays");
}

const gameWith = (plays: readonly PlayRevision[]): Extract<LoadedGame, { kind: "ready" }> => ({
  kind: "ready",
  setup: referenceGameSetup,
  gameRevision: 1,
  ruleset: PROTOTYPE_RULESET,
  output: calculateGame({ setup: referenceGameSetup, plays }, PROTOTYPE_RULESET),
});

/** The sync prop of a screen, with a handle on the listeners that the screen registers. */
const syncProp = () => {
  const listeners = new Set<() => void>();
  return {
    sync: {
      retry: async () => {},
      initialStatus: { states: {}, explanations: {} },
      readStatus: async () => ({ states: {}, explanations: {} }),
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    notify: () => {
      for (const listener of listeners) {
        listener();
      }
    },
  };
};

const recentPlays = () => within(screen.getByRole("list", { name: "Recent plays" }));

afterEach(cleanup);

describe("the plays on screen while the game synchronizes", () => {
  it("include the plays that a sync run downloaded, without reopening the game", async () => {
    let plays: readonly PlayRevision[] = [firstPlay];
    const base = createInMemoryCaptureService(referenceGameSetup, PROTOTYPE_RULESET);
    const service: CaptureService = {
      ...base,
      listPlays: async () => plays,
      getProjection: async () =>
        calculateGame({ setup: referenceGameSetup, plays }, PROTOTYPE_RULESET),
    };
    const { sync, notify } = syncProp();
    render(
      <LiveCaptureScreen
        game={gameWith(plays)}
        captureService={service}
        initialPlays={plays}
        sync={sync}
      />,
    );
    expect(recentPlays().getAllByRole("listitem")).toHaveLength(1);

    plays = [firstPlay, secondPlay];
    await act(async () => {
      notify();
    });

    await waitFor(() => expect(recentPlays().getAllByRole("listitem")).toHaveLength(2));
  });

  it("warns the operator and resets a draft when sync updates the play being reviewed", async () => {
    let plays: readonly PlayRevision[] = [firstPlay];
    const updated: PlayRevision = {
      ...firstPlay,
      revision: firstPlay.revision + 1,
      observation: {
        family: "rush",
        outcome: "rush",
        period: 1,
        segments: [
          { kind: "rush", ballCarrier: { kind: "identified", playerId: "home-22" }, yards: 19 },
        ],
      },
    };
    const service: CaptureService = {
      ...createInMemoryCaptureService(referenceGameSetup, PROTOTYPE_RULESET),
      listPlays: async () => plays,
      getProjection: async () =>
        calculateGame({ setup: referenceGameSetup, plays }, PROTOTYPE_RULESET),
    };
    const { sync, notify } = syncProp();
    render(
      <LiveCaptureScreen
        game={gameWith(plays)}
        captureService={service}
        initialPlays={plays}
        sync={sync}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Review play 1" }));
    fireEvent.change(screen.getByLabelText("Rushing yards"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("Correction reason"), { target: { value: "Wrong" } });

    plays = [updated];
    await act(async () => {
      notify();
    });

    expect(recentPlays().getByText(/19 yards/)).toBeTruthy();
    expect(screen.getByLabelText("Rushing yards")).toHaveProperty("value", "19");
    expect(screen.getByLabelText("Correction reason")).toHaveProperty("value", "");
    expect(
      await screen.findByText(
        "This play changed since you opened it. Review its latest revision, then correct it again.",
      ),
    ).toBeTruthy();
  });
});

describe("a correction that the service refuses because the play changed", () => {
  it("tells the operator, and shows the play as it is now", async () => {
    let plays: readonly PlayRevision[] = [firstPlay];
    const base = createInMemoryCaptureService(referenceGameSetup, PROTOTYPE_RULESET);
    const listPlays = vi.fn<CaptureService["listPlays"]>(async () => plays);
    const service: CaptureService = {
      ...base,
      listPlays,
      getProjection: async () =>
        calculateGame({ setup: referenceGameSetup, plays }, PROTOTYPE_RULESET),
      correctPlay: async () => {
        plays = [firstPlay, secondPlay];
        return { ok: false, code: "play_changed" };
      },
    };
    render(
      <LiveCaptureScreen game={gameWith(plays)} captureService={service} initialPlays={plays} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Review play 1" }));
    fireEvent.change(screen.getByLabelText("Correction reason"), { target: { value: "Wrong" } });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save correction" }));
    });

    expect(
      await screen.findByText(
        "This play changed since you opened it. Review its latest revision, then correct it again.",
      ),
    ).toBeTruthy();
    await waitFor(() => expect(recentPlays().getAllByRole("listitem")).toHaveLength(2));
  });
});
