import type { PlayObservation, PlayRevision } from "@stats/domain";
import { passLabels, rushLabels } from "../labels";

const summaryOf = (observation: PlayObservation): string => {
  switch (observation.outcome) {
    case "rush": {
      const kind = observation.marker === "kneelDown" ? rushLabels.kneelDown : rushLabels.rush;
      return rushLabels.playSummary(kind, observation.segments[0].yards);
    }
    case "complete":
      return passLabels.completeSummary(observation.segments[0].yards);
    case "incomplete":
      return observation.marker === "spike"
        ? passLabels.spikeSummary
        : passLabels.incompleteSummary;
  }
};

export const RecentPlays = ({ plays }: { readonly plays: readonly PlayRevision[] }) => (
  <ul aria-label={rushLabels.recentPlays} className="space-y-1">
    {[...plays].reverse().map(({ playId, observation }) => (
      <li key={playId}>{summaryOf(observation)}</li>
    ))}
  </ul>
);
