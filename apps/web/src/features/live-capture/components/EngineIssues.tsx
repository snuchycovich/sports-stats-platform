import type { EngineOutput, PlayRevision } from "@stats/domain";
import { statsLabels } from "../labels";

export const EngineIssues = ({
  issues,
  plays,
}: {
  readonly issues: EngineOutput["issues"];
  readonly plays: readonly PlayRevision[];
}) =>
  issues.length === 0 ? null : (
    <section aria-labelledby="engine-issues-heading" className="space-y-2">
      <h2 id="engine-issues-heading" className="text-xl font-semibold">
        {statsLabels.issues}
      </h2>
      <ul aria-labelledby="engine-issues-heading" className="space-y-1 text-error">
        {issues.map(({ code, playId }) => (
          <li key={`${playId}:${code}`}>
            {statsLabels.issueOnPlay(
              plays.findIndex((play) => play.playId === playId) + 1,
              statsLabels.issueDescriptions[code],
            )}
          </li>
        ))}
      </ul>
    </section>
  );
