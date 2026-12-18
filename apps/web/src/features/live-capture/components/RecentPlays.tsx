import type {
  EngineOutput,
  GameSetup,
  PlayObservation,
  PlayRevision,
  PlayerAttribution,
  TeamSide,
} from "@stats/domain";
import { attributionName, playSide } from "../format-stats";
import { passLabels, reviewLabels, rushLabels, statsLabels, syncLabels } from "../labels";
import type { SyncStatus } from "../sync/sync-status";

export const describePlay = (
  setup: GameSetup,
  side: TeamSide | undefined,
  observation: PlayObservation,
) => {
  const name = (attribution: PlayerAttribution) => attributionName(setup, side, attribution);
  switch (observation.outcome) {
    case "rush": {
      const [carry] = observation.segments;
      return observation.marker === "kneelDown"
        ? rushLabels.playSummary(rushLabels.kneelDown, carry.yards)
        : rushLabels.rushSummary(name(carry.ballCarrier), carry.yards);
    }
    case "complete": {
      const [reception] = observation.segments;
      return passLabels.completeSummary(
        name(reception.passer),
        name(reception.receiver),
        reception.yards,
      );
    }
    case "incomplete":
      return observation.marker === "spike"
        ? passLabels.spikeSummary
        : passLabels.incompleteSummary(name(observation.segments[0].passer));
  }
};

/** Plays in capture order, oldest first, with player names resolved from the right roster. */
export const RecentPlays = ({
  setup,
  plays,
  output,
  onReview,
  syncStatus,
}: {
  readonly setup: GameSetup;
  readonly plays: readonly PlayRevision[];
  readonly output: EngineOutput;
  readonly onReview?: (playId: string) => void;
  readonly syncStatus?: SyncStatus | undefined;
}) => (
  <ul aria-label={rushLabels.recentPlays} className="space-y-1">
    {plays.map((play, index) => {
      const unresolved = output.issues.some(
        (issue) => issue.playId === play.playId && issue.code === "unresolved_identity",
      );
      return (
        <li key={play.playId} className="flex flex-wrap items-center gap-2">
          <span>
            {describePlay(setup, playSide(play, output), play.observation)}
            {unresolved && ` · ${statsLabels.unresolvedFlag}`}
          </span>{" "}
          {syncStatus?.states[play.playId] !== undefined && (
            <>
              <span className="text-sm font-medium">
                {syncLabels[syncStatus.states[play.playId] ?? "local"]}
              </span>
              {syncStatus.explanations[play.playId] !== undefined && (
                <span className="text-sm text-error">{syncStatus.explanations[play.playId]}</span>
              )}
            </>
          )}
          {onReview !== undefined && (
            <button
              type="button"
              aria-label={reviewLabels.reviewPlay(index + 1)}
              className="min-h-touch min-w-touch rounded border border-gray-500 px-3"
              onClick={() => onReview(play.playId)}
            >
              {reviewLabels.review}
            </button>
          )}
        </li>
      );
    })}
  </ul>
);
