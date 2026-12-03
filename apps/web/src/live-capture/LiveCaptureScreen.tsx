import type { ContractIssue } from "@stats/contracts";
import type { GameSetup, Ruleset, Situation, TeamSide } from "@stats/domain";
import type { LoadedGame } from "../game-package/load-game";
import { labels } from "../i18n/labels";
import { formatBallPosition, formatDownAndDistance } from "./format-situation";

const otherSide = (side: TeamSide): TeamSide => (side === "home" ? "away" : "home");

const SituationList = ({
  setup,
  situation,
  ruleset,
}: {
  readonly setup: GameSetup;
  readonly situation: Situation;
  readonly ruleset: Ruleset;
}) => {
  const offense = setup[situation.possession].name;
  const defense = setup[otherSide(situation.possession)].name;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      <dt className="font-medium">{labels.possession}</dt>
      <dd className="text-possession">{offense}</dd>
      <dt className="font-medium">{labels.down}</dt>
      <dd>{formatDownAndDistance(situation, ruleset)}</dd>
      <dt className="font-medium">{labels.ballOn}</dt>
      <dd>{formatBallPosition(situation.ballPosition, offense, defense)}</dd>
    </dl>
  );
};

const ReadyGame = ({ game }: { readonly game: Extract<LoadedGame, { kind: "ready" }> }) => (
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
        {game.output.situation === null ? (
          <p>{labels.situationUnknown}</p>
        ) : (
          <SituationList
            setup={game.setup}
            situation={game.output.situation}
            ruleset={game.ruleset}
          />
        )}
      </section>
    </div>
  </>
);

const InvalidGame = ({ issues }: { readonly issues: readonly ContractIssue[] }) => (
  <div role="alert" className="space-y-2 rounded border-2 border-error p-3">
    <p className="font-medium text-error">{labels.invalidPackage}</p>
    <details>
      <summary className="min-h-touch cursor-pointer content-center">
        {labels.technicalDetails}
      </summary>
      <ul className="font-mono text-sm">
        {issues.map((issue, index) => (
          <li key={`${index}:${issue.path.join(".")}:${issue.code}`}>
            {issue.path.join(".")}: {issue.code}
          </li>
        ))}
      </ul>
    </details>
  </div>
);

const GameContent = ({ game }: { readonly game: LoadedGame }) => {
  switch (game.kind) {
    case "ready":
      return <ReadyGame game={game} />;
    case "invalid":
      return <InvalidGame issues={game.issues} />;
    case "not_found":
      return <p className="font-medium">{labels.gameNotFound}</p>;
    case "unavailable":
      return (
        <p role="alert" className="rounded border-2 border-error p-3 font-medium text-error">
          {labels.gameUnavailable}
        </p>
      );
  }
};

/**
 * Live Capture screen for a loaded game. It only presents the game it receives; loading happens
 * outside. Every result shown is provisional until it is validated.
 */
export const LiveCaptureScreen = ({ game }: { readonly game: LoadedGame }) => (
  <main className="mx-auto max-w-3xl space-y-4 p-4">
    <h1 className="text-2xl font-semibold">{labels.liveCapture}</h1>
    <GameContent game={game} />
  </main>
);
