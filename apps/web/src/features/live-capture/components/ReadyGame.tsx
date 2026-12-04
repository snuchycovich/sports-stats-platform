import type { PlayRevision, Situation } from "@stats/domain";
import { useState } from "react";
import type { CaptureService } from "../capture-service";
import type { LoadedGame } from "../game-package/load-game";
import { labels, rushLabels } from "../labels";
import type { CaptureScreenProps } from "../types/capture-screen-props";
import { PlayEntry } from "./PlayEntry";
import { RecentPlays } from "./RecentPlays";
import { SituationList } from "./SituationList";

export const ReadyGame = ({
  game,
  captureService,
}: CaptureScreenProps & { readonly game: Extract<LoadedGame, { kind: "ready" }> }) => {
  const [snapshot, setSnapshot] = useState<{
    readonly situation: Situation | null;
    readonly plays: readonly PlayRevision[];
  }>({ situation: game.output.situation, plays: [] });
  const [refreshFailed, setRefreshFailed] = useState(false);

  const savePlay: CaptureService["savePlay"] | undefined =
    captureService === undefined
      ? undefined
      : async (draft) => {
          const result = await captureService.savePlay(draft);
          if (result.ok) {
            try {
              const [plays, projection] = await Promise.all([
                captureService.listPlays(),
                captureService.getProjection(),
              ]);
              setSnapshot({ plays, situation: projection.situation });
              setRefreshFailed(false);
            } catch {
              setRefreshFailed(true);
            }
          }
          return result;
        };

  const { situation, plays } = snapshot;
  const possession = situation?.possession ?? game.setup.startingContext.possession;
  return (
    <>
      <p
        role="status"
        className="rounded border-2 border-provisional p-3 font-medium text-provisional"
      >
        {labels.provisionalStatus}
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <section aria-labelledby="live-capture-teams" className="space-y-2">
          <h2 id="live-capture-teams" className="text-xl font-semibold">
            {labels.teams}
          </h2>
          <ul>
            <li>{game.setup.home.name}</li>
            <li>{game.setup.away.name}</li>
          </ul>
        </section>
        <section aria-labelledby="live-capture-situation" className="space-y-2">
          <h2 id="live-capture-situation" className="text-xl font-semibold">
            {labels.situation}
          </h2>
          {situation === null ? (
            <p>{labels.situationUnknown}</p>
          ) : (
            <SituationList setup={game.setup} situation={situation} ruleset={game.ruleset} />
          )}
        </section>
      </div>
      {savePlay !== undefined && (
        <>
          <PlayEntry
            roster={game.setup.rosters[possession].entries}
            fieldLength={game.ruleset.fieldLength}
            savePlay={savePlay}
          />
          {plays.length > 0 && (
            <section aria-label={rushLabels.recentPlays}>
              <h2 className="text-xl font-semibold">{rushLabels.recentPlays}</h2>
              <RecentPlays plays={plays} />
            </section>
          )}
          {refreshFailed && (
            <p role="alert" className="text-error">
              {rushLabels.refreshFailed}
            </p>
          )}
        </>
      )}
    </>
  );
};
