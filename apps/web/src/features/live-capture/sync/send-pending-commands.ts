import type { CaptureCommand } from "@stats/contracts";
import type { CaptureStore } from "../dexie-capture-service";
import { playRequestOf } from "./play-request";
import { staleCorrectionOf } from "./stale-correction";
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
  /** Called after each change that the screen can show: a request fixed, an answer recorded. */
  readonly onProgress?: () => void;
};

type Refusal = Parameters<CaptureStore["recordConflict"]>[1];

/** An error body that has a code and a message, whatever else the server says in it. */
const serverErrorOf = async (response: Response): Promise<Refusal["error"]> => {
  const body: unknown = await response.json().catch(() => undefined);
  const error =
    typeof body === "object" && body !== null && "error" in body ? body.error : undefined;
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return { ...error, code: error.code, message: error.message };
  }
  return { code: "unexpected_response", message: "The server refused the command." };
};

/**
 * What to keep when the server refuses a command: a 409 is a change someone else made, and
 * another client error means the command is refused as it stands. A timeout, a rate limit, or
 * a server error is temporary, so nothing is kept and the command is sent again.
 */
const refusalOf = async (response: Response): Promise<Refusal | undefined> => {
  const { status } = response;
  if (status === 409) {
    return { kind: "conflict", status, error: await serverErrorOf(response) };
  }
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return { kind: "rejected", status, error: await serverErrorOf(response) };
  }
  return undefined;
};

/**
 * Records what the server answered to a command. It returns the game revision the command was
 * acknowledged at, or `undefined` when the run must stop: the command was refused (and is kept
 * as a conflict when it will not be accepted as it is), the answer is not usable, or the
 * acknowledgment skipped a revision, which is recorded as a gap.
 */
const settle = async (
  store: CaptureStore,
  command: CaptureCommand,
  response: Response,
  knownRevision: number,
): Promise<number | undefined> => {
  if (!response.ok) {
    const refusal = await refusalOf(response);
    if (refusal !== undefined) {
      await store.recordConflict(command.commandId, refusal);
    }
    return undefined;
  }
  const revision = Number(response.headers.get("x-game-revision"));
  if (!Number.isInteger(revision) || revision <= knownRevision) {
    return undefined;
  }
  const gap = revision > knownRevision + 1;
  await store.acknowledgeCommand(command.commandId, {
    status: response.status,
    gameRevision: revision,
    ...(gap ? { gap: true as const } : {}),
  });
  return gap ? undefined : revision;
};

/** The causal position of the earliest command kept as a conflict, if there is one. */
const firstConflictSequence = async (
  store: CaptureStore,
  gameId: string,
): Promise<number | undefined> => {
  const sequences = (await store.listConflicts(gameId)).map(
    ({ command }) => command.diagnostics.localSequence,
  );
  return sequences.length === 0 ? undefined : Math.min(...sequences);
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
  onProgress = () => {},
}: Sender): Promise<void> => {
  if (await store.hasOpenGap(gameId)) {
    onStop();
    return;
  }
  // Commands before a conflict do not depend on it and are still sent; everything after waits.
  const firstConflict = await firstConflictSequence(store, gameId);
  let verifiedRevision = await store.getVerifiedRevision(gameId);
  const serverPlays = new Map(
    ((await store.getServerState(gameId))?.plays ?? []).map((play) => [play.playId, play]),
  );
  for (const { command, request: fixed } of await store.listPendingEntries(gameId)) {
    // A correction that was never sent is a conflict when the server holds a later revision of
    // its play. The proposal is kept as it is, with the server's play as the explanation, and
    // the commands that follow it wait. A command that was sent has its request replayed, and
    // the server resolves its key.
    if (firstConflict !== undefined && command.diagnostics.localSequence > firstConflict) {
      onStop();
      return;
    }
    const stale = fixed === undefined ? staleCorrectionOf(command, serverPlays) : undefined;
    if (stale !== undefined) {
      await store.recordConflict(command.commandId, stale);
      onProgress();
      onStop();
      return;
    }
    const knownRevision = Math.max(command.expectedGameRevision, verifiedRevision);
    const request =
      fixed ??
      (await store.setCommandRequest(command.commandId, playRequestOf(command, knownRevision)));
    if (fixed === undefined) {
      onProgress();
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
    const acknowledged = await settle(store, command, response, knownRevision);
    onProgress();
    if (acknowledged === undefined) {
      onStop();
      return;
    }
    verifiedRevision = acknowledged;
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
