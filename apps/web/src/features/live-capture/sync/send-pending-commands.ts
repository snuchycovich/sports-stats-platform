import type { CaptureStore } from "../dexie-capture-service";
import { playRequestOf } from "./play-request";
import type { PlayRequest } from "./play-request";

type Sender = {
  readonly store: CaptureStore;
  readonly gameId: string;
  readonly apiBaseUrl: string;
  readonly fetch: typeof fetch;
};

/**
 * The response, or `undefined` when the request never completed. A browser reports a network
 * failure as a `TypeError`; any other error is not a transport failure and is thrown on.
 */
const sendOrNothing = async (
  send: typeof fetch,
  url: string,
  request: PlayRequest,
): Promise<Response | undefined> => {
  try {
    return await send(url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
    });
  } catch (error) {
    if (error instanceof TypeError) {
      return undefined;
    }
    throw error;
  }
};

/**
 * Sends the pending commands of a game to the play API, one at a time in causal order. The
 * revision a command is first sent with is the higher of the one it was captured at and the last
 * verified revision of our own acknowledged writes, so plays captured offline from the same
 * revision can follow each other. A run starts from the verified revision that earlier runs
 * stored, so a command sent again after a reload is judged against its true base. It advances only when a write is
 * acknowledged at exactly the known revision plus one. A larger one means that someone else's
 * changes were not seen: the write is recorded as acknowledged across a gap, the run stops, and
 * nothing is sent for the game until the gap is resolved. The request is stored before
 * its first send and sent unchanged ever after. A command that is not accepted, or whose request
 * never completes, stops the run, and its dependents wait.
 * See docs/technical/synchronization.md, "Command contract".
 */
export const sendPendingCommands = async ({
  store,
  gameId,
  apiBaseUrl,
  fetch: send,
}: Sender): Promise<void> => {
  if (await store.hasOpenGap(gameId)) {
    return;
  }
  let verifiedRevision = await store.getVerifiedRevision(gameId);
  for (const { command, request: fixed } of await store.listPendingEntries(gameId)) {
    const knownRevision = Math.max(command.expectedGameRevision, verifiedRevision);
    const request = fixed ?? playRequestOf(command, knownRevision);
    if (fixed === undefined) {
      await store.setCommandRequest(command.commandId, request);
    }
    const response = await sendOrNothing(
      send,
      `${apiBaseUrl.replace(/\/+$/, "")}${request.path}`,
      request,
    );
    if (response === undefined) {
      return;
    }
    const revision = Number(response.headers.get("x-game-revision"));
    if (!response.ok || !Number.isInteger(revision) || revision <= knownRevision) {
      return;
    }
    if (revision > knownRevision + 1) {
      await store.acknowledgeCommand(command.commandId, {
        status: response.status,
        gameRevision: revision,
        gap: true,
      });
      return;
    }
    await store.acknowledgeCommand(command.commandId, {
      status: response.status,
      gameRevision: revision,
    });
    verifiedRevision = revision;
  }
};
