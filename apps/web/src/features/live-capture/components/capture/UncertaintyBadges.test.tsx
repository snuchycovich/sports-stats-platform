import type { UncertaintyReason } from "@stats/domain";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, expectTypeOf, it } from "vitest";
import { UncertaintyBadges } from "./UncertaintyBadges";

type Tone = "attention" | "error";
type Treatment = { readonly text: string; readonly tone: Tone };

const ALL_TONES = ["neutral", "attention", "error", "success"] as const;

// Names every reason, so a reason added later fails the typecheck here.
const treatments: Readonly<Record<UncertaintyReason, Treatment>> = {
  missing_details: { text: "Missing details", tone: "attention" },
  unresolved_identity: { text: "Unresolved player", tone: "attention" },
  inconsistent_consequence: { text: "Does not match the observed situation", tone: "attention" },
  unsupported_consequence: { text: "Unsupported consequence", tone: "attention" },
  sync_conflict: { text: "Sync conflict", tone: "error" },
  pending_delivery: { text: "Pending delivery", tone: "attention" },
};

const cases = Object.entries(treatments).map(([reason, treatment]) => ({
  reason: reason as UncertaintyReason,
  ...treatment,
}));

const badgeList = (): HTMLElement => screen.getByRole("list", { name: "Uncertainty" });

afterEach(cleanup);

describe("UncertaintyBadges", () => {
  it("takes the reasons of one play", () => {
    expectTypeOf(UncertaintyBadges)
      .parameter(0)
      .toEqualTypeOf<{ readonly reasons: readonly UncertaintyReason[] }>();
  });

  it.each(cases)("shows $reason as $text in the $tone tone", ({ reason, text, tone }) => {
    render(<UncertaintyBadges reasons={[reason]} />);

    const item = within(badgeList()).getByRole("listitem");
    expect(item.textContent).toBe(text);
    const badge = within(item).getByText(text, { exact: true });
    const usedTones = ALL_TONES.filter(
      (name) =>
        badge.classList.contains(`bg-${name}-soft`) &&
        badge.classList.contains(`text-on-${name}-soft`),
    );
    expect(usedTones).toStrictEqual([tone]);
  });

  it("gives each reason its own text and a hidden icon, so none depends on color alone", () => {
    const drawings = cases.map(({ reason, text }) => {
      render(<UncertaintyBadges reasons={[reason]} />);
      const icon = screen.getByText(text, { exact: true }).querySelector('svg[aria-hidden="true"]');
      const drawing = icon?.innerHTML;
      cleanup();
      return drawing;
    });

    expect(drawings.filter((drawing) => drawing === undefined || drawing === "")).toEqual([]);
    expect(new Set(cases.map(({ text }) => text)).size).toBe(cases.length);
  });

  it("shows one badge per reason, in the given order", () => {
    render(<UncertaintyBadges reasons={["unresolved_identity", "sync_conflict"]} />);

    expect(
      within(badgeList())
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toStrictEqual(["Unresolved player", "Sync conflict"]);
  });

  it("marks the badges as a list, which Safari drops from lists without markers", () => {
    render(<UncertaintyBadges reasons={["missing_details"]} />);

    expect(badgeList().getAttribute("role")).toBe("list");
  });

  it("renders nothing when the play has no reason", () => {
    const { container } = render(<UncertaintyBadges reasons={[]} />);

    expect(container.childElementCount).toBe(0);
  });

  it("is not in the tab order", () => {
    render(<UncertaintyBadges reasons={["missing_details", "pending_delivery"]} />);

    expect(within(badgeList()).queryAllByRole("button")).toEqual([]);
    expect(badgeList().querySelectorAll("[tabindex]")).toHaveLength(0);
  });
});
