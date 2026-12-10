import type {
  EngineOutput,
  GameSetup,
  PlayObservation,
  PlayRevision,
  PlayerAttribution,
  TeamSide,
} from "@stats/domain";
import { attributionName } from "../format-stats";
import { passLabels, rushLabels, statsLabels } from "../labels";

const summaryOf = (setup: GameSetup, side: TeamSide | undefined, observation: PlayObservation) => {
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
}: {
  readonly setup: GameSetup;
  readonly plays: readonly PlayRevision[];
  readonly output: EngineOutput;
}) => (
  <ul aria-label={rushLabels.recentPlays} className="space-y-1">
    {plays.map(({ playId, observation }) => {
      const side =
        observation.observedContext?.possession ??
        output.plays.find((result) => result.playId === playId)?.before?.possession;
      const unresolved = output.issues.some(
        (issue) => issue.playId === playId && issue.code === "unresolved_identity",
      );
      return (
        <li key={playId}>
          {summaryOf(setup, side, observation)}
          {unresolved && ` · ${statsLabels.unresolvedFlag}`}
        </li>
      );
    })}
  </ul>
);
