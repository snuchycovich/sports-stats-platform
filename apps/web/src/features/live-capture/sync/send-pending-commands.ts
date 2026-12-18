import type { CaptureStore } from "../dexie-capture-service";
import { playRequestOf } from "./play-request";
import type { RunOutcome } from "./sync-controller";
import { syncServerState } from "./sync-server-state";
import { fetchOrUndefined } from "./transport";

type Sender = {
  readonly store: CaptureStore;
  readonly gameId: string;
  readonly apiBaseUrl: string;
  readonly fetch: typeof fetch;
  /** Called when the run ends before every pending command was sent. */
  readonly onStop?: () => void;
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
  onStop = () => {},
}: Sender): Promise<void> => {
  if (await store.hasOpenGap(gameId)) {
    onStop();
    return;
  }
  let verifiedRevision = await store.getVerifiedRevision(gameId);
  const serverRevisions = new Map(
    ((await store.getServerState(gameId))?.plays ?? []).map((play) => [play.playId, play.revision]),
  );
  for (const { command, request: fixed } of await store.listPendingEntries(gameId)) {
    // A correction that was never sent is a conflict when the server holds a later revision of
    // its play. The proposal stays as it is, and so do the commands that follow it. A command
    // that was sent has its request replayed, and the server resolves its key.
    if (
      fixed === undefined &&
      command.commandType === "correct_play" &&
      (serverRevisions.get(command.target.playId) ?? 0) > command.expectedPlayRevision
    ) {
      onStop();
      return;
    }
    const knownRevision = Math.max(command.expectedGameRevision, verifiedRevision);
    const request = fixed ?? playRequestOf(command, knownRevision);
    if (fixed === undefined) {
      await store.setCommandRequest(command.commandId, request);
    }
    const response = await fetchOrUndefined(
      send,
      `${apiBaseUrl.replace(/\/+$/, "")}${request.path}`,
      { method: request.method, headers: request.headers, body: request.body },
    );
    if (response === undefined) {
      onStop();
      return;
    }
    const revision = Number(response.headers.get("x-game-revision"));
    if (!response.ok || !Number.isInteger(revision) || revision <= knownRevision) {
      onStop();
      return;
    }
    if (revision > knownRevision + 1) {
      await store.acknowledgeCommand(command.commandId, {
        status: response.status,
        gameRevision: revision,
        gap: true,
      });
      onStop();
      return;
    }
    await store.acknowledgeCommand(command.commandId, {
      status: response.status,
      gameRevision: revision,
    });
    verifiedRevision = revision;
  }
};

/** One upload of the pending commands, and how it ended. */
const uploadPendingCommands = async (sender: Omit<Sender, "onStop">): Promise<RunOutcome> => {
  let stopped = false;
  await sendPendingCommands({
    ...sender,
    onStop: () => {
      stopped = true;
    },
  });
  return stopped ? "stopped" : "complete";
};

/**
 * Uploads, and recovers when the upload stops at a revision gap: the missing server changes are
 * downloaded and applied, and the dependents are sent in the same run once the stored server
 * state covers the acknowledged revision. Any other stop ends the run.
 */
const uploadAndRecover = async (sender: Omit<Sender, "onStop">): Promise<RunOutcome> => {
  const outcome = await uploadPendingCommands(sender);
  if (outcome === "complete" || !(await sender.store.hasOpenGap(sender.gameId))) {
    return outcome;
  }
  const recovered = await syncServerState(sender);
  if (recovered === "stopped" || (await sender.store.hasOpenGap(sender.gameId))) {
    return "stopped";
  }
  return uploadAndRecover(sender);
};

/**
 * One sync run of a game: it starts from the snapshot when there is no server state. With
 * nothing to send it catches up with the changes after its cursor; otherwise it uploads the
 * pending commands, recovering at a revision gap. It returns `"complete"` when every
 * pending command was sent, and `"stopped"` when a transport failure, an unresolved gap, a
 * conflict, or a refusal ended it early.
 * See docs/technical/synchronization.md, "Conflicts, ordering, and recovery".
 */
export const syncOutbox = async (sender: Omit<Sender, "onStop">): Promise<RunOutcome> => {
  const { store, gameId } = sender;
  if (
    (await store.getServerState(gameId)) === undefined &&
    (await syncServerState(sender)) === "stopped"
  ) {
    return "stopped";
  }
  const nothingToSend = (await store.listPendingEntries(gameId)).length === 0;
  if (nothingToSend && !(await store.hasOpenGap(gameId))) {
    return syncServerState(sender);
  }
  return uploadAndRecover(sender);
};
