import type { GameSetup, Ruleset, Situation, TeamSide } from "@stats/domain";
import { formatBallPosition, formatDownAndDistance } from "../format-situation";
import { labels } from "../labels";

const otherSide = (side: TeamSide): TeamSide => (side === "home" ? "away" : "home");

export const SituationList = ({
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
