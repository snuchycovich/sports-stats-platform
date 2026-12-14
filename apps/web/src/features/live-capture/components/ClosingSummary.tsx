import type { PlayRevision, UncertaintySummary } from "@stats/domain";
import { useEffect, useRef } from "react";
import { closingLabels } from "../labels";
import { actionClass } from "./field-validation";

const reasonOrder = [
  "missing_details",
  "unresolved_identity",
  "inconsistent_consequence",
  "unsupported_consequence",
  "sync_conflict",
  "pending_delivery",
] as const;

/** Asks the operator to confirm the end of capture, showing what stays uncertain. */
export const ClosingSummary = ({
  summary,
  plays,
  failed,
  onConfirm,
  onCancel,
}: {
  readonly summary: UncertaintySummary;
  readonly plays: readonly PlayRevision[];
  readonly failed: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) => {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="closing-summary-heading"
      className="space-y-3 rounded border-2 border-gray-500 p-4"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          onCancel();
        }
      }}
    >
      <h2
        id="closing-summary-heading"
        ref={headingRef}
        tabIndex={-1}
        className="text-xl font-semibold"
      >
        {closingLabels.summaryTitle}
      </h2>
      <p>{closingLabels.uncertainPlays(summary.playCount)}</p>
      {summary.playCount > 0 && (
        <>
          <ul aria-label={closingLabels.affectedPlays} className="space-y-1">
            {summary.playIds.map((playId) => (
              <li key={playId}>
                {closingLabels.play(plays.findIndex((play) => play.playId === playId) + 1)}
              </li>
            ))}
          </ul>
          <ul aria-label={closingLabels.byReason} className="space-y-1">
            {reasonOrder
              .filter((reason) => summary.reasons[reason] > 0)
              .map((reason) => (
                <li key={reason}>
                  {closingLabels.reasonCount(
                    closingLabels.reasons[reason],
                    summary.reasons[reason],
                  )}
                </li>
              ))}
          </ul>
        </>
      )}
      {failed && (
        <p role="alert" className="text-error">
          {closingLabels.closeFailed}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button type="button" className={actionClass} onClick={onConfirm}>
          {closingLabels.confirm}
        </button>
        <button type="button" className={actionClass} onClick={onCancel}>
          {closingLabels.cancel}
        </button>
      </div>
    </div>
  );
};
