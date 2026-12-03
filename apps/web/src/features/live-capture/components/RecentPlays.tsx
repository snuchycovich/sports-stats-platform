import type { PlayRevision } from "@stats/domain";
import { rushLabels } from "../labels";

export const RecentPlays = ({ plays }: { readonly plays: readonly PlayRevision[] }) => (
  <ul aria-label={rushLabels.recentPlays} className="space-y-1">
    {[...plays].reverse().map(({ playId, observation }) => {
      if (observation.family !== "rush") {
        return null;
      }
      const kind = observation.marker === "kneelDown" ? rushLabels.kneelDown : rushLabels.rush;
      return <li key={playId}>{rushLabels.playSummary(kind, observation.segments[0].yards)}</li>;
    })}
  </ul>
);
