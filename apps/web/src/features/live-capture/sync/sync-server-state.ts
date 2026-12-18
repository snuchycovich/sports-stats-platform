import { parseGameSnapshot } from "@stats/contracts";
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

/**
 * Brings the server state of a game up to date. A game with no stored state starts from the
 * snapshot, which is validated with the shared contract before anything is written. Nothing is
 * stored when the request fails or the body is invalid, so the previous state stays whole.
 * See docs/technical/synchronization.md, "Conflicts, ordering, and recovery".
 */
export const syncServerState = async ({
  store,
  gameId,
  apiBaseUrl,
  fetch: send,
}: ServerStateSync): Promise<RunOutcome> => {
  if ((await store.getServerState(gameId)) !== undefined) {
    return "complete";
  }
  const response = await fetchOrUndefined(
    send,
    `${apiBaseUrl.replace(/\/+$/, "")}/games/${encodeURIComponent(gameId)}/snapshot`,
    { method: "GET", headers: { accept: "application/json" } },
  );
  if (response === undefined || !response.ok) {
    return "stopped";
  }
  const parsed = parseGameSnapshot(await jsonOf(response));
  if (!parsed.ok || parsed.value.gameId !== gameId) {
    return "stopped";
  }
  const { cursor, gameRevision, plays } = parsed.value;
  await store.saveServerState({ gameId, cursor, gameRevision, plays });
  return "complete";
};
