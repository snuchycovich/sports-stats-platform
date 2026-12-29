import type { CaptureCompleteness, ReviewStatus } from "@stats/domain";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, expectTypeOf, it } from "vitest";
import type { SyncState } from "../../features/live-capture/sync/sync-status";
import { StatusBadge } from "./StatusBadge";
import type { StatusBadgeProps } from "./StatusBadge";

type Tone = "neutral" | "attention" | "error" | "success";
type Treatment = {
  readonly text: string;
  readonly tone: Tone;
  /** A dashed border means that the state is not final yet. */
  readonly dashed?: true;
};

const ALL_TONES: readonly Tone[] = ["neutral", "attention", "error", "success"];

// Each record names every value of its type, so a state added later fails the typecheck here.
const completeness: Readonly<Record<CaptureCompleteness, Treatment>> = {
  minimal: { text: "Minimal details", tone: "neutral", dashed: true },
  needs_details: { text: "Needs details", tone: "attention" },
  complete: { text: "Details complete", tone: "success" },
};
const review: Readonly<Record<ReviewStatus, Treatment>> = {
  draft: { text: "Draft", tone: "neutral", dashed: true },
  needs_review: { text: "Needs review", tone: "attention" },
  confirmed: { text: "Confirmed", tone: "success" },
};
const sync: Readonly<Record<SyncState, Treatment>> = {
  local: { text: "Local", tone: "neutral" },
  pending: { text: "Pending", tone: "neutral" },
  synced: { text: "Synced", tone: "success" },
  conflict: { text: "Conflict", tone: "error" },
};
// These have no shared type yet; see docs/technical/domain-model.md, "Ordered log and revisions".
const capture: Readonly<Record<"in_progress" | "closed", Treatment>> = {
  in_progress: { text: "In progress", tone: "neutral" },
  closed: { text: "Closed", tone: "neutral" },
};
const result: Readonly<Record<"provisional" | "validated", Treatment>> = {
  provisional: { text: "Provisional", tone: "neutral", dashed: true },
  validated: { text: "Validated", tone: "success" },
};
const certainty: Readonly<Record<"uncertain", Treatment>> = {
  uncertain: { text: "Uncertain", tone: "attention" },
};

const dimensions = { completeness, review, sync, capture, result, certainty };

const cases = Object.entries(dimensions).flatMap(([dimension, treatments]) =>
  Object.entries<Treatment>(treatments).map(([value, treatment]) => ({
    dimension,
    value,
    ...treatment,
    // The records above list exactly the values that the props accept.
    props: { dimension, value } as StatusBadgeProps,
  })),
);

const badge = (text: string): HTMLElement => screen.getByText(text, { exact: true });

afterEach(cleanup);

describe("StatusBadge", () => {
  it.each(cases)(
    "shows $dimension $value as $text in the $tone tone",
    ({ props, text, tone, dashed }) => {
      render(<StatusBadge {...props} />);

      const classes = badge(text).classList;
      const usedTones = ALL_TONES.filter(
        (name) => classes.contains(`bg-${name}-soft`) && classes.contains(`text-on-${name}-soft`),
      );
      expect(usedTones).toStrictEqual([tone]);
      expect(classes.contains("border-dashed")).toBe(dashed === true);
    },
  );

  it("gives each state its own text and icon, so none depends on color alone", () => {
    const treatments = cases.map(({ props, text }) => {
      render(<StatusBadge {...props} />);
      const icon = badge(text).querySelector('svg[aria-hidden="true"]');
      const drawing = icon?.innerHTML;
      cleanup();
      return { text, drawing };
    });

    expect(treatments.filter(({ drawing }) => drawing === undefined || drawing === "")).toEqual([]);
    expect(new Set(treatments.map(({ drawing }) => drawing)).size).toBe(cases.length);
    expect(new Set(treatments.map(({ text }) => text)).size).toBe(cases.length);
  });

  it("accepts only the values of the given dimension", () => {
    type ValueOf<Dimension> = Extract<StatusBadgeProps, { readonly dimension: Dimension }>["value"];

    expectTypeOf<ValueOf<"completeness">>().toEqualTypeOf<CaptureCompleteness>();
    expectTypeOf<ValueOf<"review">>().toEqualTypeOf<ReviewStatus>();
    expectTypeOf<ValueOf<"sync">>().toEqualTypeOf<SyncState>();
    expectTypeOf<ValueOf<"capture">>().toEqualTypeOf<keyof typeof capture>();
    expectTypeOf<ValueOf<"result">>().toEqualTypeOf<keyof typeof result>();
    expectTypeOf<ValueOf<"certainty">>().toEqualTypeOf<keyof typeof certainty>();
  });
});
