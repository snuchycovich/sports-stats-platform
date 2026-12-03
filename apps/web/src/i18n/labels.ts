import type { Down } from "@stats/domain";

type Labels = {
  readonly downs: Readonly<Record<Down, "1st" | "2nd" | "3rd" | "4th">>;
  /** Distance of a goal-to-go series, as in "2nd & goal". */
  readonly goal: string;
  readonly midfield: string;
  /** A yard line named after the team whose half it is in, as in "Home 25". */
  readonly yardLine: (teamName: string, yardLine: number) => string;
};

/** Every text displayed by the web app, in English. */
export const labels: Labels = {
  downs: { 1: "1st", 2: "2nd", 3: "3rd", 4: "4th" },
  goal: "goal",
  midfield: "Midfield",
  yardLine: (teamName, yardLine) => `${teamName} ${yardLine}`,
};
