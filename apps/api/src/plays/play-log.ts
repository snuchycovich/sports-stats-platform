import type { PlayRevision } from "@stats/domain";

/**
 * Current play log of each game, as the plays endpoints need it. Command receipts and expected
 * revisions belong to `PlayStore` (ISSUE-029), which will implement this port in PostgreSQL.
 * See docs/adr/ADR-007-resource-oriented-play-api.md, decision 5.
 */
export type PlayLog = {
  readonly append: (play: PlayRevision) => Promise<void>;
  /** Current revision of each play of the game, in append order. */
  readonly current: (gameId: string) => Promise<readonly PlayRevision[]>;
};

/** Keeps the play log in process memory; it is lost when the API stops. */
export const createInMemoryPlayLog = (): PlayLog => {
  const plays: PlayRevision[] = [];
  return {
    append: async (play) => {
      plays.push(play);
    },
    current: async (gameId) => plays.filter((play) => play.gameId === gameId),
  };
};
