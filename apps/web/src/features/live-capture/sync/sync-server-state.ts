import { parseGameChanges, parseGameSnapshot } from "@stats/contracts";
import type { PlayRevision } from "@stats/domain";
import type { CaptureStore } from "../dexie-capture-service";
import type { RunOutcome } from "./sync-controller";
import { fetchOrUndefined } from "./transport";

type ServerStateSync = {
  readonly store: CaptureStore;
  readonly gameId: string;
  readonly apiBaseUrl: string;
  readonly fetch: typeof fetch;
};

/** The JSON body of a response, or `undefined` when it is not JSON. */
const jsonOf = async (response: Response): Promise<unknown> => {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
};

const compare = (a: string, b: string): number => {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
};

/** The plays of the server, in the order it keeps them: by order key, then by play ID. */
const inServerOrder = (plays: Iterable<PlayRevision>): readonly PlayRevision[] =>
  [...plays].sort((a, b) => compare(a.orderKey, b.orderKey) || compare(a.playId, b.playId));

/** Replaces the server state with the snapshot of the game, validated before it is stored. */
const downloadSnapshot = async ({
  store,
  gameId,
  gameUrl,
  send,
}: {
  readonly store: CaptureStore;
  readonly gameId: string;
  readonly gameUrl: string;
  readonly send: typeof fetch;
}): Promise<RunOutcome> => {
  const response = await fetchOrUndefined(send, `${gameUrl}/snapshot`, {
    method: "GET",
    headers: { accept: "application/json" },
  });
  if (response === undefined || !response.ok) {
    return "stopped";
  }
  const parsed = parseGameSnapshot(await jsonOf(response));
  if (!parsed.ok || parsed.value.gameId !== gameId) {
    return "stopped";
  }
  const { cursor, gameRevision, plays } = parsed.value;
  if (plays.some((play) => play.gameId !== gameId)) {
    return "stopped";
  }
  await store.saveServerState({ gameId, cursor, gameRevision, plays });
  await store.resolveCoveredGaps(gameId);
  return "complete";
};

/**
 * Brings the server state of a game up to date. A game with no stored state starts from the
 * snapshot; one with a cursor reads the changes after it and applies them in game revision
 * order. A cursor the server no longer serves, answered with 410, is replaced by a fresh
 * snapshot, and the next read resumes from the snapshot's cursor. Every body is validated with
 * the shared contracts before anything is written. Plays must belong to this game, and changes
 * must cover every revision from the stored state through the response's revision. The plays,
 * revision, and cursor are stored in one write, so a failed request or invalid body leaves the
 * previous state whole.
 * See docs/technical/synchronization.md, "Conflicts, ordering, and recovery".
 */
export const syncServerState = async ({
  store,
  gameId,
  apiBaseUrl,
  fetch: send,
}: ServerStateSync): Promise<RunOutcome> => {
  const gameUrl = `${apiBaseUrl.replace(/\/+$/, "")}/games/${encodeURIComponent(gameId)}`;
  const state = await store.getServerState(gameId);
  if (state === undefined) {
    return downloadSnapshot({ store, gameId, gameUrl, send });
  }
  const response = await fetchOrUndefined(
    send,
    `${gameUrl}/changes?after=${encodeURIComponent(state.cursor)}`,
    { method: "GET", headers: { accept: "application/json" } },
  );
  if (response === undefined) {
    return "stopped";
  }
  if (response.status === 410) {
    return downloadSnapshot({ store, gameId, gameUrl, send });
  }
  if (!response.ok) {
    return "stopped";
  }
  const parsed = parseGameChanges(await jsonOf(response));
  if (!parsed.ok) {
    return "stopped";
  }
  const { changes, nextCursor, gameRevision } = parsed.value;
  const current = new Map(state.plays.map((play) => [play.playId, play]));
  let appliedRevision = state.gameRevision;
  for (const change of [...changes].sort((a, b) => a.gameRevision - b.gameRevision)) {
    if (change.gameRevision !== appliedRevision + 1 || change.play.gameId !== gameId) {
      return "stopped";
    }
    current.set(change.play.playId, change.play);
    appliedRevision = change.gameRevision;
  }
  if (appliedRevision !== gameRevision) {
    return "stopped";
  }
  await store.saveServerState({
    gameId,
    cursor: nextCursor,
    gameRevision,
    plays: inServerOrder(current.values()),
  });
  await store.resolveCoveredGaps(gameId);
  return "complete";
};
