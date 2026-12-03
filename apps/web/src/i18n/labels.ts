import type { Down } from "@stats/domain";

type Labels = {
  readonly appName: string;
  readonly liveCapture: string;
  readonly teams: string;
  readonly situation: string;
  readonly possession: string;
  readonly down: string;
  readonly ballOn: string;
  readonly downs: Readonly<Record<Down, "1st" | "2nd" | "3rd" | "4th">>;
  /** Distance of a goal-to-go series, as in "2nd & goal". */
  readonly goal: string;
  readonly midfield: string;
  /** A yard line named after the team whose half it is in, as in "Home 25". */
  readonly yardLine: (teamName: string, yardLine: number) => string;
  readonly provisionalStatus: string;
  readonly situationUnknown: string;
  readonly invalidPackage: string;
  readonly technicalDetails: string;
  readonly gameNotFound: string;
  readonly gameUnavailable: string;
};

/** Every text displayed by the web app, in English. */
export const labels: Labels = {
  appName: "Statika",
  liveCapture: "Live capture",
  teams: "Teams",
  situation: "Situation",
  possession: "Possession",
  down: "Down",
  ballOn: "Ball on",
  downs: { 1: "1st", 2: "2nd", 3: "3rd", 4: "4th" },
  goal: "goal",
  midfield: "Midfield",
  yardLine: (teamName, yardLine) => `${teamName} ${yardLine}`,
  provisionalStatus:
    "Provisional: results are calculated on this device and are not yet validated.",
  situationUnknown: "The situation cannot be calculated.",
  invalidPackage: "The game package could not be read.",
  technicalDetails: "Technical details",
  gameNotFound: "Game not found",
  gameUnavailable: "The game could not be loaded. Check the connection and try again.",
};
