import { distanceToGain } from "@stats/domain";
import type { Down, FieldPosition, Ruleset, Situation } from "@stats/domain";
import { labels } from "../i18n/labels";

export const formatDown = (down: Down): (typeof labels.downs)[Down] => labels.downs[down];

/**
 * "1st & 10", or "2nd & goal" in a goal-to-go series. The "&" is football notation and is not
 * translated.
 */
export const formatDownAndDistance = (situation: Situation, ruleset: Ruleset): string => {
  const distance = distanceToGain(situation, ruleset);
  return `${formatDown(situation.down)} & ${distance === "goal" ? labels.goal : distance}`;
};

/** The yard line named after the team whose half the ball is in, or "Midfield". */
export const formatBallPosition = (
  position: FieldPosition,
  offenseName: string,
  defenseName: string,
): string => {
  switch (position.side) {
    case "midfield":
      return labels.midfield;
    case "own":
      return labels.yardLine(offenseName, position.yardLine);
    case "opponent":
      return labels.yardLine(defenseName, position.yardLine);
  }
};
