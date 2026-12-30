import { PROTOTYPE_RULESET, calculateGame } from "@stats/domain";
import type { EngineOutput, GameSetup, PlayRevision } from "@stats/domain";
import { referenceGameAfterCorrection, referenceGameSetup } from "@stats/test-fixtures";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { SyncStatus } from "../../sync/sync-status";
import { describePlay } from "../RecentPlays";
import { PlayTimeline } from "./PlayTimeline";

const setup = referenceGameSetup;
const outputOf = (plays: readonly PlayRevision[]): EngineOutput =>
  calculateGame({ setup, plays }, PROTOTYPE_RULESET);

// Plays 1 to 6; play 4 needs details and review, and its carrier is an unresolved #33.
const plays = referenceGameAfterCorrection;
const output = outputOf(plays);

const syncStatus: SyncStatus = {
  states: {
    "ref-play-1": "synced",
    "ref-play-2": "pending",
    "ref-play-3": "local",
    "ref-play-5": "conflict",
  },
  explanations: { "ref-play-5": "The play was changed on another device." },
};

type Props = {
  plays?: readonly PlayRevision[];
  output?: EngineOutput;
  syncStatus?: SyncStatus;
  onReview?: (playId: string) => void;
};

const renderTimeline = (props: Props = {}) =>
  render(<PlayTimeline setup={setup} plays={plays} output={output} {...props} />);

const timeline = (): HTMLElement => screen.getByRole("list", { name: "Play timeline" });
/** The rows of the timeline, without the lists nested in them. */
const rows = (): HTMLElement[] => Array.from(timeline().children) as HTMLElement[];
const row = (playNumber: number): HTMLElement => rows()[playNumber - 1] as HTMLElement;
const has = (element: HTMLElement, text: string): boolean =>
  within(element).queryByText(text, { exact: true }) !== null;
const description = (play: PlayRevision): string => describePlay(setup, "home", play.observation);

afterEach(cleanup);

describe("PlayTimeline", () => {
  it("takes the plays, the engine output, and optional sync states and review action", () => {
    expectTypeOf(PlayTimeline).parameter(0).toEqualTypeOf<{
      readonly setup: GameSetup;
      readonly plays: readonly PlayRevision[];
      readonly output: EngineOutput;
      readonly syncStatus?: SyncStatus;
      readonly onReview?: (playId: string) => void;
    }>();
  });

  it("lists the plays in an ordered list by order key, each described in words", () => {
    renderTimeline({ plays: [...plays].reverse() });

    expect(timeline().tagName).toBe("OL");
    expect(rows()).toHaveLength(plays.length);
    plays.forEach((play, index) => {
      expect(row(index + 1).textContent).toContain(description(play));
    });
  });

  it("orders plays with the same order key by play ID, as the domain does", () => {
    const [first, second, ...rest] = plays as [PlayRevision, PlayRevision, ...PlayRevision[]];
    const sameKey: PlayRevision = { ...second, orderKey: first.orderKey };
    const changed = [sameKey, first, ...rest];
    renderTimeline({ plays: changed, output: outputOf(changed) });

    expect(row(1).textContent).toContain(description(first));
    expect(row(2).textContent).toContain(description(sameKey));
  });

  describe("completeness and review", () => {
    it.each([
      {
        captureCompleteness: "complete",
        reviewStatus: "needs_review",
        shown: ["Details complete", "Needs review"],
      },
      {
        captureCompleteness: "minimal",
        reviewStatus: "confirmed",
        shown: ["Minimal details", "Confirmed"],
      },
      {
        captureCompleteness: "needs_details",
        reviewStatus: "draft",
        shown: ["Needs details", "Draft"],
      },
    ] as const)(
      "shows completeness and review apart ($captureCompleteness, $reviewStatus)",
      ({ captureCompleteness, reviewStatus, shown }) => {
        const [first, ...rest] = plays as [PlayRevision, ...PlayRevision[]];
        const changed = [{ ...first, captureCompleteness, reviewStatus }, ...rest];
        renderTimeline({ plays: changed, output: outputOf(changed) });

        expect(shown.filter((text) => !has(row(1), text))).toStrictEqual([]);
      },
    );

    it("shows complete and confirmed plays", () => {
      renderTimeline();

      expect(has(row(1), "Details complete")).toBe(true);
      expect(has(row(1), "Confirmed")).toBe(true);
    });

    it("shows a play that needs details and review", () => {
      renderTimeline();

      expect(has(row(4), "Needs details")).toBe(true);
      expect(has(row(4), "Needs review")).toBe(true);
    });

    it("shows a minimal draft", () => {
      const [first, ...rest] = plays as [PlayRevision, ...PlayRevision[]];
      const minimal: PlayRevision = {
        ...first,
        captureCompleteness: "minimal",
        reviewStatus: "draft",
      };
      const changed = [minimal, ...rest];
      renderTimeline({ plays: changed, output: outputOf(changed) });

      expect(has(row(1), "Minimal details")).toBe(true);
      expect(has(row(1), "Draft")).toBe(true);
    });
  });

  describe("synchronization", () => {
    it.each([
      { playNumber: 1, state: "Synced" },
      { playNumber: 2, state: "Pending" },
      { playNumber: 3, state: "Local" },
      { playNumber: 5, state: "Conflict" },
    ])("shows play $playNumber as $state", ({ playNumber, state }) => {
      renderTimeline({ syncStatus });

      expect(has(row(playNumber), state)).toBe(true);
    });

    it("explains a conflict on its play only", () => {
      renderTimeline({ syncStatus });

      const explanation = "The play was changed on another device.";
      expect(rows().filter((element) => element.textContent?.includes(explanation))).toStrictEqual([
        row(5),
      ]);
    });

    it("shows no sync state for a play without one, nor without sync status", () => {
      renderTimeline({ syncStatus });
      for (const state of ["Synced", "Pending", "Local", "Conflict"]) {
        expect(has(row(6), state)).toBe(false);
      }
      cleanup();

      renderTimeline();
      for (const state of ["Synced", "Pending", "Local", "Conflict"]) {
        expect(rows().some((element) => has(element, state))).toBe(false);
      }
    });
  });

  describe("uncertainty", () => {
    const reasons = (playNumber: number): (string | null)[] => {
      const list = within(row(playNumber)).queryByRole("list", { name: "Uncertainty" });
      return list === null
        ? []
        : within(list)
            .getAllByRole("listitem")
            .map((item) => item.textContent);
    };

    it("shows the reasons that the domain gives for each play", () => {
      renderTimeline({ syncStatus });

      expect(reasons(1)).toStrictEqual([]);
      expect(reasons(2)).toStrictEqual(["Pending delivery"]);
      expect(reasons(3)).toStrictEqual(["Pending delivery"]);
      expect(reasons(4)).toStrictEqual(["Missing details", "Unresolved player"]);
      expect(reasons(5)).toStrictEqual(["Sync conflict"]);
      expect(reasons(6)).toStrictEqual([]);
    });

    it("shows the consequence issues that the engine reports for a play", () => {
      const withIssues: EngineOutput = {
        ...output,
        issues: [
          ...output.issues,
          { code: "inconsistent_consequence", playId: "ref-play-1" },
          { code: "unsupported_consequence", playId: "ref-play-6" },
        ],
      };
      renderTimeline({ output: withIssues });

      expect(reasons(1)).toStrictEqual(["Does not match the observed situation"]);
      expect(reasons(6)).toStrictEqual(["Unsupported consequence"]);
    });

    it("has no delivery reasons without sync status", () => {
      renderTimeline();

      expect(reasons(2)).toStrictEqual([]);
      expect(reasons(4)).toStrictEqual(["Missing details", "Unresolved player"]);
    });
  });

  describe("review", () => {
    it("is not offered without a handler", () => {
      renderTimeline();

      expect(within(timeline()).queryAllByRole("button")).toEqual([]);
    });

    it("opens a play with a native button named after its number", () => {
      const onReview = vi.fn<(playId: string) => void>();
      renderTimeline({ onReview });

      const button = within(row(4)).getByRole("button", { name: "Review play 4" });
      expect(button.tagName).toBe("BUTTON");
      fireEvent.click(button);

      expect(onReview).toHaveBeenCalledExactlyOnceWith("ref-play-4");
    });
  });
});
