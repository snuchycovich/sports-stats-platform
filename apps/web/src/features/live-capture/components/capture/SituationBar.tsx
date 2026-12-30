import type { GameSetup, Ruleset, Situation, TeamSide } from "@stats/domain";
import type { ReactNode } from "react";
import { focusRing } from "../../../../shared/components/control-styles";
import { formatBallPosition, formatDownAndDistance } from "../../format-situation";
import { labels, situationBarLabels } from "../../labels";

const otherSide = (side: TeamSide): TeamSide => (side === "home" ? "away" : "home");

/** Minutes and two-digit seconds, as in "2:05". */
const formatClock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** A zone of the bar, which becomes a button when it can be edited. */
const Zone = ({
  onEdit,
  editLabel,
  children,
}: {
  readonly onEdit: (() => void) | undefined;
  readonly editLabel: string;
  readonly children: ReactNode;
}) =>
  onEdit === undefined ? (
    <div className="flex flex-wrap items-center gap-x-3">{children}</div>
  ) : (
    <button
      type="button"
      onClick={onEdit}
      className={`flex min-h-touch cursor-pointer flex-wrap items-center gap-x-3 rounded-control border border-control px-3 ${focusRing}`}
    >
      <span className="sr-only">{editLabel}: </span>
      {children}
    </button>
  );

/**
 * The game situation shown during capture. Period, clock, and score appear only when given: the
 * clock in particular is optional, because capture is not linked to the officials' clock.
 * See docs/ux/capture-flows.md, "Screen zones".
 */
export const SituationBar = ({
  setup,
  ruleset,
  situation,
  period,
  clockSeconds,
  score,
  onEditSituation,
  onEditPeriod,
}: {
  readonly setup: GameSetup;
  readonly ruleset: Ruleset;
  readonly situation: Situation | null;
  readonly period?: number;
  readonly clockSeconds?: number;
  readonly score?: { readonly home: number; readonly away: number };
  readonly onEditSituation?: () => void;
  readonly onEditPeriod?: () => void;
}) => {
  const team = (side: TeamSide) =>
    score === undefined
      ? setup[side].name
      : situationBarLabels.teamScore(setup[side].name, score[side]);

  return (
    <section
      aria-label={labels.situation}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 text-base font-semibold"
    >
      <div className="flex flex-wrap items-center gap-x-2">
        <span>{team("home")}</span>
        <span aria-hidden="true">–</span>
        <span>{team("away")}</span>
      </div>
      {period !== undefined && (
        <Zone onEdit={onEditPeriod} editLabel={situationBarLabels.editPeriod}>
          <span>{situationBarLabels.period(period)}</span>
        </Zone>
      )}
      {clockSeconds !== undefined && <span>{formatClock(clockSeconds)}</span>}
      <Zone onEdit={onEditSituation} editLabel={situationBarLabels.editSituation}>
        {situation === null ? (
          <span>{labels.situationUnknown}</span>
        ) : (
          <>
            <span className="text-possession">
              {situationBarLabels.ball(setup[situation.possession].name)}
            </span>
            <span>{formatDownAndDistance(situation, ruleset)}</span>
            <span>
              {formatBallPosition(
                situation.ballPosition,
                setup[situation.possession].name,
                setup[otherSide(situation.possession)].name,
              )}
            </span>
          </>
        )}
      </Zone>
    </section>
  );
};
