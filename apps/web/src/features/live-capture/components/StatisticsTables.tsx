import type { EngineOutput, GameSetup, TeamSide } from "@stats/domain";
import { formatPassing, formatReceiving, formatRushing, subjectName } from "../format-stats";
import { statsLabels } from "../labels";

const sides: readonly TeamSide[] = ["home", "away"];

const Cell = ({ children }: { readonly children: string | number }) => (
  <td className="px-2 py-1">{children}</td>
);

const Header = ({ children }: { readonly children: string }) => (
  <th scope="col" className="px-2 py-1 text-left font-medium">
    {children}
  </th>
);

const RowHeader = ({ children }: { readonly children: string }) => (
  <th scope="row" className="px-2 py-1 text-left font-medium">
    {children}
  </th>
);

export const StatisticsTables = ({
  setup,
  output,
}: {
  readonly setup: GameSetup;
  readonly output: EngineOutput;
}) => (
  <>
    <section aria-labelledby="team-totals-heading" className="space-y-2">
      <h2 id="team-totals-heading" className="text-xl font-semibold">
        {statsLabels.teamTotals}
      </h2>
      <div className="overflow-x-auto">
        <table aria-labelledby="team-totals-heading" className="w-full text-left">
          <thead>
            <tr>
              <Header>{statsLabels.team}</Header>
              <Header>{statsLabels.rushing}</Header>
              <Header>{statsLabels.passing}</Header>
              <Header>{statsLabels.firstDowns}</Header>
              <Header>{statsLabels.totalOffense}</Header>
            </tr>
          </thead>
          <tbody>
            {sides.map((side) => {
              const line = output.teamStats[side];
              return (
                <tr key={side}>
                  <RowHeader>{setup[side].name}</RowHeader>
                  <Cell>{formatRushing(line.rushing)}</Cell>
                  <Cell>{formatPassing(line.passing)}</Cell>
                  <Cell>{line.firstDowns.rushing + line.firstDowns.passing}</Cell>
                  <Cell>{line.totalOffenseYards}</Cell>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
    <section aria-labelledby="player-totals-heading" className="space-y-2">
      <h2 id="player-totals-heading" className="text-xl font-semibold">
        {statsLabels.playerTotals}
      </h2>
      {sides.map((side) => {
        const lines = output.playerStats.filter((line) => line.team === side);
        if (lines.length === 0) {
          return null;
        }
        const headingId = `player-totals-${side}`;
        return (
          <div key={side} className="overflow-x-auto">
            <h3 id={headingId} className="font-medium">
              {statsLabels.playersOf(setup[side].name)}
            </h3>
            <table aria-labelledby={headingId} className="w-full text-left">
              <thead>
                <tr>
                  <Header>{statsLabels.player}</Header>
                  <Header>{statsLabels.rushing}</Header>
                  <Header>{statsLabels.passing}</Header>
                  <Header>{statsLabels.receiving}</Header>
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => {
                  const name = subjectName(setup, side, line.subject);
                  return (
                    <tr key={name}>
                      <RowHeader>{name}</RowHeader>
                      <Cell>{formatRushing(line.rushing)}</Cell>
                      <Cell>{formatPassing(line.passing)}</Cell>
                      <Cell>{formatReceiving(line.receiving)}</Cell>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })}
    </section>
  </>
);
