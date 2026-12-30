import { PROTOTYPE_RULESET } from "@stats/domain";
import type { GameSetup, Ruleset, Situation } from "@stats/domain";
import { referenceGameSetup } from "@stats/test-fixtures";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { SituationBar } from "./SituationBar";

// Home ball, 2nd & 7 on the opponent's 38.
const homeDrive: Situation = {
  possession: "home",
  down: 2,
  ballPosition: { side: "opponent", yardLine: 38 },
  lineToGain: { kind: "position", position: { side: "opponent", yardLine: 31 } },
};

const awayGoalToGo: Situation = {
  possession: "away",
  down: 3,
  ballPosition: { side: "opponent", yardLine: 5 },
  lineToGain: { kind: "goal" },
};

const awayOwnHalf: Situation = {
  possession: "away",
  down: 1,
  ballPosition: { side: "own", yardLine: 20 },
  lineToGain: { kind: "position", position: { side: "own", yardLine: 30 } },
};

type Props = Parameters<typeof SituationBar>[0];

const renderBar = (props: Partial<Props> = {}) =>
  render(
    <SituationBar
      setup={referenceGameSetup}
      ruleset={PROTOTYPE_RULESET}
      situation={homeDrive}
      {...props}
    />,
  );

const bar = (): HTMLElement => screen.getByRole("region", { name: "Situation" });
const text = (): string => bar().textContent ?? "";

afterEach(cleanup);

describe("SituationBar", () => {
  it("takes the calculated situation and optional period, clock, score, and edit actions", () => {
    expectTypeOf(SituationBar).parameter(0).toEqualTypeOf<{
      readonly setup: GameSetup;
      readonly ruleset: Ruleset;
      readonly situation: Situation | null;
      readonly period?: number;
      readonly clockSeconds?: number;
      readonly score?: { readonly home: number; readonly away: number };
      readonly onEditSituation?: () => void;
      readonly onEditPeriod?: () => void;
    }>();
  });

  it("shows both teams, the team in possession, down and distance, and the ball position", () => {
    renderBar();

    expect(text()).toContain("Reference Home");
    expect(text()).toContain("Reference Away");
    expect(within(bar()).getByText("Reference Home ball")).toBeDefined();
    expect(within(bar()).getByText("2nd & 7")).toBeDefined();
    expect(within(bar()).getByText("Reference Away 38")).toBeDefined();
  });

  it.each([
    {
      name: "goal to go",
      situation: awayGoalToGo,
      possession: "Reference Away ball",
      down: "3rd & goal",
      ball: "Reference Home 5",
    },
    {
      name: "own half",
      situation: awayOwnHalf,
      possession: "Reference Away ball",
      down: "1st & 10",
      ball: "Reference Away 20",
    },
  ])(
    "names the ball position after the half it is in ($name)",
    ({ situation, possession, down, ball }) => {
      renderBar({ situation });

      expect(within(bar()).getByText(possession)).toBeDefined();
      expect(within(bar()).getByText(down)).toBeDefined();
      expect(within(bar()).getByText(ball)).toBeDefined();
    },
  );

  it("says the situation is unknown when it cannot be calculated", () => {
    renderBar({ situation: null });

    expect(within(bar()).getByText("The situation cannot be calculated.")).toBeDefined();
    expect(text()).not.toContain(" & ");
    expect(text()).not.toContain(" ball");
  });

  describe("period, clock, and score", () => {
    it("are absent when not given", () => {
      renderBar();

      expect(text()).not.toMatch(/Q\d/);
      expect(text()).not.toMatch(/\d+:\d\d/);
      expect(text()).not.toMatch(/Reference Home \d/);
    });

    it("shows the period", () => {
      renderBar({ period: 2 });

      expect(within(bar()).getByText("Q2")).toBeDefined();
    });

    it.each([
      { clockSeconds: 125, shown: "2:05" },
      { clockSeconds: 9, shown: "0:09" },
      { clockSeconds: 720, shown: "12:00" },
      { clockSeconds: 0, shown: "0:00" },
    ])("shows $clockSeconds seconds as $shown", ({ clockSeconds, shown }) => {
      renderBar({ clockSeconds });

      expect(within(bar()).getByText(shown)).toBeDefined();
    });

    it("shows the score next to each team", () => {
      renderBar({ score: { home: 7, away: 3 } });

      expect(within(bar()).getByText("Reference Home 7")).toBeDefined();
      expect(within(bar()).getByText("Reference Away 3")).toBeDefined();
    });
  });

  describe("edit actions", () => {
    it("are not offered without a handler", () => {
      renderBar({ period: 1 });

      expect(within(bar()).queryAllByRole("button")).toEqual([]);
    });

    it("opens the situation with a native button", () => {
      const onEditSituation = vi.fn<() => void>();
      renderBar({ onEditSituation });

      const button = within(bar()).getByRole("button", { name: /Edit situation/ });
      expect(button.tagName).toBe("BUTTON");
      expect(within(button).getByText("2nd & 7")).toBeDefined();
      fireEvent.click(button);
      expect(onEditSituation).toHaveBeenCalledOnce();
    });

    it("opens the period with a native button", () => {
      const onEditPeriod = vi.fn<() => void>();
      renderBar({ period: 2, onEditPeriod });

      const button = within(bar()).getByRole("button", { name: /Edit period/ });
      expect(button.tagName).toBe("BUTTON");
      expect(within(button).getByText("Q2")).toBeDefined();
      fireEvent.click(button);
      expect(onEditPeriod).toHaveBeenCalledOnce();
    });

    it("still lets an unknown situation be corrected", () => {
      const onEditSituation = vi.fn<() => void>();
      renderBar({ situation: null, onEditSituation });

      fireEvent.click(within(bar()).getByRole("button", { name: /Edit situation/ }));
      expect(onEditSituation).toHaveBeenCalledOnce();
    });
  });
});
