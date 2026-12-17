import type { CaptureStore } from "../dexie-capture-service";
import { playRequestOf } from "./play-request";

type Sender = {
  readonly store: CaptureStore;
  readonly gameId: string;
  readonly apiBaseUrl: string;
  readonly fetch: typeof fetch;
};

/**
 * Sends the pending commands of a game to the play API, one at a time in causal order. The
 * revision a command is first sent with is the higher of the one it was captured at and the last
 * verified revision of our own acknowledged writes, so plays captured offline from the same
 * revision can follow each other. A run starts from the verified revision that earlier runs
 * stored, so a command sent again after a reload is judged against its true base. It advances only when a write is
 * acknowledged at exactly the known revision plus one: a larger one means that someone else's
 * changes were not seen, and the run stops before the next command. The request is stored before
 * its first send and sent unchanged ever after. A command that is not accepted stops the run,
 * and its dependents wait.
 * See docs/technical/synchronization.md, "Command contract".
 */
export const sendPendingCommands = async ({
  store,
  gameId,
  apiBaseUrl,
  fetch: send,
}: Sender): Promise<void> => {
  let verifiedRevision = await store.getVerifiedRevision(gameId);
  for (const { command, request: fixed } of await store.listPendingEntries(gameId)) {
    const knownRevision = Math.max(command.expectedGameRevision, verifiedRevision);
    const request = fixed ?? playRequestOf(command, knownRevision);
    if (fixed === undefined) {
      await store.setCommandRequest(command.commandId, request);
    }
    const response = await send(`${apiBaseUrl.replace(/\/+$/, "")}${request.path}`, {
      method: request.method,
      headers: request.headers,
      body: request.body,
    });
    const revision = Number(response.headers.get("x-game-revision"));
    if (!response.ok || revision !== knownRevision + 1) {
      return;
    }
    await store.acknowledgeCommand(command.commandId, {
      status: response.status,
      gameRevision: revision,
    });
    verifiedRevision = revision;
  }
};
