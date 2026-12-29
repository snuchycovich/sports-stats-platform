import type { CaptureCompleteness, ReviewStatus } from "@stats/domain";
import {
  BadgeCheck,
  CheckCheck,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CloudCheck,
  CloudUpload,
  Eye,
  FilePen,
  GitCompareArrows,
  HardDrive,
  Hourglass,
  ListChecks,
  Lock,
  TriangleAlert,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { statusLabels } from "../i18n/labels";

/** The values of each state dimension; see docs/technical/domain-model.md. */
type StatusValues = {
  readonly completeness: CaptureCompleteness;
  readonly review: ReviewStatus;
  readonly sync: "local" | "pending" | "synced" | "conflict";
  readonly capture: "in_progress" | "closed";
  readonly result: "provisional" | "validated";
  readonly certainty: "uncertain";
};

type Dimension = keyof StatusValues;

/** One dimension with one of its own values. */
export type StatusBadgeProps = {
  [Name in Dimension]: { readonly dimension: Name; readonly value: StatusValues[Name] };
}[Dimension];

/** Whether someone has to act: nothing to do, to complete, blocked, or done. */
const toneClasses = {
  neutral: "bg-neutral-soft text-on-neutral-soft",
  attention: "bg-attention-soft text-on-attention-soft",
  error: "bg-error-soft text-on-error-soft",
  success: "bg-success-soft text-on-success-soft",
} as const;

type Treatment = {
  readonly icon: LucideIcon;
  readonly tone: keyof typeof toneClasses;
  /** The state is not final yet, which a dashed border shows. */
  readonly open?: true;
};

/** Values are unique across dimensions, so each one identifies its treatment. */
const treatments: Readonly<Record<StatusBadgeProps["value"], Treatment>> = {
  minimal: { icon: CircleDashed, tone: "neutral", open: true },
  needs_details: { icon: ListChecks, tone: "attention" },
  complete: { icon: CircleCheck, tone: "success" },

  draft: { icon: FilePen, tone: "neutral", open: true },
  needs_review: { icon: Eye, tone: "attention" },
  confirmed: { icon: CheckCheck, tone: "success" },

  local: { icon: HardDrive, tone: "neutral" },
  pending: { icon: CloudUpload, tone: "neutral" },
  synced: { icon: CloudCheck, tone: "success" },
  conflict: { icon: GitCompareArrows, tone: "error" },

  in_progress: { icon: CircleDot, tone: "neutral" },
  closed: { icon: Lock, tone: "neutral" },

  provisional: { icon: Hourglass, tone: "neutral", open: true },
  validated: { icon: BadgeCheck, tone: "success" },

  uncertain: { icon: TriangleAlert, tone: "attention" },
};

/**
 * A state as an icon and a short text, so that it never depends on color alone. `dimension`
 * limits which values the caller can pass.
 */
export const StatusBadge = ({ value }: StatusBadgeProps) => {
  const { icon: Icon, tone, open } = treatments[value];
  return (
    <span
      className={`inline-flex min-h-7 items-center gap-1.5 rounded-control border border-current px-2 text-sm font-semibold whitespace-nowrap ${
        toneClasses[tone]
      } ${open === true ? "border-dashed" : "border-solid"}`}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {statusLabels[value]}
    </span>
  );
};
