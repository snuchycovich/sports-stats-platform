import type { UncertaintyReason } from "@stats/domain";
import {
  Ban,
  CloudUpload,
  GitCompareArrows,
  ListChecks,
  TriangleAlert,
  UserRoundX,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { closingLabels, uncertaintyLabels } from "../../labels";

/** A conflict blocks until resolved; every other reason only asks for attention. */
const toneClasses = {
  attention: "bg-attention-soft text-on-attention-soft",
  error: "bg-error-soft text-on-error-soft",
} as const;

type Treatment = { readonly icon: LucideIcon; readonly tone: keyof typeof toneClasses };

const treatments: Readonly<Record<UncertaintyReason, Treatment>> = {
  missing_details: { icon: ListChecks, tone: "attention" },
  unresolved_identity: { icon: UserRoundX, tone: "attention" },
  inconsistent_consequence: { icon: TriangleAlert, tone: "attention" },
  unsupported_consequence: { icon: Ban, tone: "attention" },
  sync_conflict: { icon: GitCompareArrows, tone: "error" },
  pending_delivery: { icon: CloudUpload, tone: "attention" },
};

/**
 * The reasons that keep one play uncertain, as an icon and a short text each, in the given order.
 * Reasons come from `listPlayUncertainty`; see docs/technical/domain-model.md,
 * "Ordered log and revisions".
 */
export const UncertaintyBadges = ({
  reasons,
}: {
  readonly reasons: readonly UncertaintyReason[];
}) => {
  if (reasons.length === 0) {
    return null;
  }
  return (
    <ul role="list" aria-label={uncertaintyLabels.list} className="flex flex-wrap gap-1.5">
      {reasons.map((reason) => {
        const { icon: Icon, tone } = treatments[reason];
        return (
          <li key={reason}>
            <span
              className={`inline-flex min-h-7 items-center gap-1.5 rounded-control border border-current px-2 text-sm font-semibold whitespace-nowrap ${toneClasses[tone]}`}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {closingLabels.reasons[reason]}
            </span>
          </li>
        );
      })}
    </ul>
  );
};
