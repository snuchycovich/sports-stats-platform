import { selectCurrentPlays } from "@stats/domain";
import type { PlayRevision } from "@stats/domain";

/** Outcome of a correction; a conflict carries the play's current revision. */
type CorrectionResult =
  | { readonly kind: "accepted" }
  | { readonly kind: "conflict"; readonly current: PlayRevision }
  | { readonly kind: "not_found" };

/**
 * Play revisions of each game, as the plays endpoints need them. Command receipts and expected
 * game revisions belong to `PlayStore` (ISSUE-029), which will implement this port in PostgreSQL.
 * See docs/adr/ADR-007-resource-oriented-play-api.md, decision 5.
 */
export type PlayLog = {
  readonly append: (play: PlayRevision) => Promise<void>;
  /**
   * Retains the play as the next revision when the stored current revision is the expected one;
   * the check and the write are one step.
   */
  readonly correct: (play: PlayRevision, expectedRevision: number) => Promise<CorrectionResult>;
  /** Current revision of each play of the game, ordered by `orderKey`. */
  readonly current: (gameId: string) => Promise<readonly PlayRevision[]>;
};

/** Keeps every revision in process memory; it is lost when the API stops. */
export const createInMemoryPlayLog = (): PlayLog => {
  const history: PlayRevision[] = [];
  const currentOf = (gameId: string): readonly PlayRevision[] =>
    selectCurrentPlays(history.filter((play) => play.gameId === gameId));
  return {
    append: async (play) => {
      history.push(play);
    },
    correct: async (play, expectedRevision) => {
      const stored = currentOf(play.gameId).find((candidate) => candidate.playId === play.playId);
      if (stored === undefined) {
        return { kind: "not_found" };
      }
      if (stored.revision !== expectedRevision) {
        return { kind: "conflict", current: stored };
      }
      history.push(play);
      return { kind: "accepted" };
    },
    current: async (gameId) => currentOf(gameId),
  };
};
