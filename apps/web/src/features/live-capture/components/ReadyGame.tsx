import type { EngineOutput, PlayRevision, UncertaintySummary } from "@stats/domain";
import { useCallback, useEffect, useState } from "react";
import type { CaptureService } from "../capture-service";
import type { LoadedGame } from "../game-package/load-game";
import { closingLabels, labels, reviewLabels, rushLabels, statsLabels } from "../labels";
import type { SyncStatus } from "../sync/sync-status";
import type { CaptureScreenProps } from "../types/capture-screen-props";
import { playSide } from "../format-stats";
import { ClosingSummary } from "./ClosingSummary";
import { EngineIssues } from "./EngineIssues";
import { actionClass } from "./field-validation";
import { PlayEntry } from "./PlayEntry";
import { RecentPlays } from "./RecentPlays";
import { ReviewEntry } from "./ReviewEntry";
import { SituationList } from "./SituationList";
import { StatisticsTables } from "./StatisticsTables";

type ReadyLoadedGame = Extract<LoadedGame, { kind: "ready" }>;

/** The prepared game's revision and the version references its results are calculated with. */
const GamePackageDetails = ({ game }: { readonly game: ReadyLoadedGame }) => {
  const details = [
    { term: labels.gameRevision, value: String(game.gameRevision) },
    { term: labels.ruleset, value: game.setup.versions.ruleset },
    { term: labels.statisticalPolicy, value: game.setup.versions.statisticalPolicy },
  ];
  return (
    <section aria-labelledby="live-capture-game-package" className="space-y-2">
      <h2 id="live-capture-game-package" className="text-xl font-semibold">
        {labels.gamePackage}
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {details.map(({ term, value }) => (
          <div key={term} className="contents">
            <dt className="font-medium">{term}</dt>
            <dd className="font-mono">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
};

export const ReadyGame = ({
  game,
  captureService,
  initialPlays = [],
  closure,
  sync,
}: CaptureScreenProps & { readonly game: ReadyLoadedGame }) => {
  const [snapshot, setSnapshot] = useState<{
    readonly output: EngineOutput;
    readonly plays: readonly PlayRevision[];
  }>({ output: game.output, plays: initialPlays });
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [review, setReview] = useState<{ readonly playId: string; readonly revision: number }>();
  const [syncStatus, setSyncStatus] = useState<SyncStatus | undefined>(sync?.initialStatus);

  const refreshSyncStatus = useCallback(async (): Promise<void> => {
    try {
      setSyncStatus(await sync?.readStatus());
    } catch {
      setSyncStatus(undefined);
    }
  }, [sync]);

  const [closed, setClosed] = useState(closure?.closed ?? false);
  const [closingSummary, setClosingSummary] = useState<UncertaintySummary>();
  const [closeError, setCloseError] = useState<"summary" | "close">();

  const openClosingSummary = async (): Promise<void> => {
    if (closure === undefined) {
      return;
    }
    setCloseError(undefined);
    try {
      setClosingSummary(await closure.getSummary());
    } catch {
      setCloseError("summary");
    }
  };

  const confirmClosing = async (): Promise<void> => {
    if (closure === undefined) {
      return;
    }
    setCloseError(undefined);
    const closedOk = await closure.close().then(
      ({ ok }) => ok,
      () => false,
    );
    if (closedOk) {
      setClosed(true);
      setClosingSummary(undefined);
    } else {
      setCloseError("close");
    }
  };

  const closeReview = useCallback(() => setReview(undefined), []);

  const refresh = useCallback(
    async (service: CaptureService): Promise<void> => {
      try {
        const [plays, projection] = await Promise.all([
          service.listPlays(),
          service.getProjection(),
        ]);
        setSnapshot({ plays, output: projection });
        setRefreshFailed(false);
        await refreshSyncStatus();
      } catch {
        setRefreshFailed(true);
      }
    },
    [refreshSyncStatus],
  );

  // After every sync run the plays are read again too, so that the operator sees what other
  // devices changed, not only the sync state of the plays.
  useEffect(
    () =>
      sync?.subscribe(() =>
        captureService === undefined ? void refreshSyncStatus() : void refresh(captureService),
      ),
    [sync, captureService, refresh, refreshSyncStatus],
  );

  const savePlay: CaptureService["savePlay"] | undefined =
    captureService === undefined
      ? undefined
      : async (draft) => {
          const result = await captureService.savePlay(draft);
          if (result.ok) {
            await refresh(captureService);
          }
          return result;
        };

  const correctPlay: CaptureService["correctPlay"] | undefined =
    captureService === undefined
      ? undefined
      : async (playId, draft, reason, expectedRevision) => {
          const result = await captureService.correctPlay(playId, draft, reason, expectedRevision);
          if (result.ok && expectedRevision !== undefined) {
            setReview((current) =>
              current?.playId === playId && current.revision <= expectedRevision
                ? { playId, revision: expectedRevision + 1 }
                : current,
            );
          }
          if (result.ok || ("code" in result && result.code === "play_changed")) {
            await refresh(captureService);
          }
          return result;
        };

  const { output, plays } = snapshot;
  const { situation } = output;
  // An unknown situation keeps the possession the operator last observed.
  const possession =
    situation?.possession ??
    plays.at(-1)?.observation.observedContext?.possession ??
    game.setup.startingContext.possession;
  const reviewedIndex = plays.findIndex((play) => play.playId === review?.playId);
  const reviewed = plays[reviewedIndex];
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
      <GamePackageDetails game={game} />
      <StatisticsTables setup={game.setup} output={output} />
      <EngineIssues issues={output.issues} plays={plays} />
      {savePlay !== undefined && (
        <>
          {closed ? (
            <p className="font-medium">{closingLabels.closed}</p>
          ) : (
            <>
              <PlayEntry
                roster={game.setup.rosters[possession].entries}
                fieldLength={game.ruleset.fieldLength}
                savePlay={savePlay}
                onOpen={closeReview}
              />
              {closure !== undefined && (
                <button type="button" className={actionClass} onClick={openClosingSummary}>
                  {closingLabels.endCapture}
                </button>
              )}
              {closeError === "summary" && (
                <p role="alert" className="text-error">
                  {closingLabels.summaryFailed}
                </p>
              )}
              {closingSummary !== undefined && (
                <ClosingSummary
                  summary={closingSummary}
                  plays={plays}
                  failed={closeError === "close"}
                  onConfirm={confirmClosing}
                  onCancel={() => {
                    setClosingSummary(undefined);
                    setCloseError(undefined);
                  }}
                />
              )}
            </>
          )}
          {plays.length === 0 ? (
            <p>{statsLabels.noPlays}</p>
          ) : (
            <section aria-label={rushLabels.recentPlays}>
              <h2 className="text-xl font-semibold">{rushLabels.recentPlays}</h2>
              <RecentPlays
                setup={game.setup}
                plays={plays}
                output={output}
                onReview={(playId) => {
                  const play = plays.find((candidate) => candidate.playId === playId);
                  if (play !== undefined) {
                    setReview({ playId, revision: play.revision });
                  }
                }}
                syncStatus={syncStatus}
              />
            </section>
          )}
          {reviewed !== undefined && correctPlay !== undefined && captureService !== undefined && (
            <>
              {review !== undefined && reviewed.revision > review.revision && (
                <p role="alert" className="text-error">
                  {reviewLabels.playChanged}
                </p>
              )}
              <ReviewEntry
                key={`${reviewed.playId}:${reviewed.revision}`}
                setup={game.setup}
                output={output}
                play={reviewed}
                playNumber={reviewedIndex + 1}
                roster={game.setup.rosters[playSide(reviewed, output) ?? possession].entries}
                fieldLength={game.ruleset.fieldLength}
                correctPlay={correctPlay}
                listRevisions={captureService.listRevisions}
                onClose={closeReview}
              />
            </>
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
