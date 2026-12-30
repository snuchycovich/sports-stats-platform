import { listPlayUncertainty } from "@stats/domain";
import type { EngineOutput, GameSetup, PlayRevision } from "@stats/domain";
import { Button } from "../../../../shared/components/Button";
import { List, ListItem } from "../../../../shared/components/List";
import { StatusBadge } from "../../../../shared/components/StatusBadge";
import { playSide } from "../../format-stats";
import { reviewLabels, timelineLabels } from "../../labels";
import type { SyncStatus } from "../../sync/sync-status";
import { describePlay } from "../RecentPlays";
import { UncertaintyBadges } from "./UncertaintyBadges";

const byOrderKey = (a: PlayRevision, b: PlayRevision): number =>
  a.orderKey < b.orderKey ? -1 : Number(a.orderKey > b.orderKey);

/**
 * The plays of the game in order, each with its completeness, review, and sync states and the
 * reasons that keep it uncertain. States come from the plays, the engine issues, and the sync
 * status; see docs/technical/domain-model.md, "Ordered log and revisions".
 */
export const PlayTimeline = ({
  setup,
  plays,
  output,
  syncStatus,
  onReview,
}: {
  readonly setup: GameSetup;
  readonly plays: readonly PlayRevision[];
  readonly output: EngineOutput;
  readonly syncStatus?: SyncStatus;
  readonly onReview?: (playId: string) => void;
}) => {
  const ordered = [...plays].sort(byOrderKey);
  const uncertainty = listPlayUncertainty({
    plays,
    issues: output.issues,
    deliveryStates: Object.entries(syncStatus?.states ?? {}).map(([playId, status]) => ({
      playId,
      status,
    })),
  });

  return (
    <List label={timelineLabels.list} ordered>
      {ordered.map((play, index) => {
        const syncState = syncStatus?.states[play.playId];
        const explanation = syncStatus?.explanations[play.playId];
        const reasons = uncertainty.find(({ playId }) => playId === play.playId)?.reasons ?? [];
        return (
          <ListItem key={play.playId}>
            <span className="grow">
              {describePlay(setup, playSide(play, output), play.observation)}
            </span>
            <StatusBadge dimension="completeness" value={play.captureCompleteness} />
            <StatusBadge dimension="review" value={play.reviewStatus} />
            {syncState !== undefined && <StatusBadge dimension="sync" value={syncState} />}
            <UncertaintyBadges reasons={reasons} />
            {explanation !== undefined && <span className="text-sm text-error">{explanation}</span>}
            {onReview !== undefined && (
              <Button
                aria-label={reviewLabels.reviewPlay(index + 1)}
                onClick={() => onReview(play.playId)}
              >
                {reviewLabels.review}
              </Button>
            )}
          </ListItem>
        );
      })}
    </List>
  );
};
