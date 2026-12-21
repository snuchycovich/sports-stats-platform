import type { CaptureCommand, GamePackage } from "@stats/contracts";
import {
  calculateGame,
  createPlayObservation,
  findRuleset,
  selectCurrentPlays,
  summarizeUncertainty,
} from "@stats/domain";
import type { PlayDraft, PlayRevision, Ruleset, UncertaintySummary } from "@stats/domain";
import Dexie from "dexie";
import type { Table } from "dexie";
import { correctedRevision, newPlayRevision } from "./capture-service";
import type { CaptureService, RevisionEntry } from "./capture-service";
import type { PlayRequest } from "./sync/play-request";
import { staleCorrectionOf } from "./sync/stale-correction";
import type { SyncState } from "./sync/sync-status";

/** Whether live capture is still active; it is separate from the validation of the results. */
type CaptureStatus = "open" | "closed";

type StoredGame = {
  readonly gameId: string;
  readonly gamePackage: GamePackage;
  /** Absent on games prepared before closing existed, which are open. */
  readonly captureStatus?: CaptureStatus;
};

type StoredRevision = {
  readonly gameId: string;
  readonly playId: string;
  readonly revision: number;
  readonly play: PlayRevision;
  readonly reason?: string;
};

type StoredCommand = {
  readonly commandId: string;
  readonly gameId: string;
  readonly localSequence: number;
  readonly command: CaptureCommand;
  /** Fixed before the first send, so that every retry sends the same request. */
  readonly request?: PlayRequest;
  /** Set when the server accepted the command; it then leaves the pending queue. */
  readonly acknowledgment?: Acknowledgment;
  /** Set when the server refused the command, or its target moved: it waits for a decision. */
  readonly conflict?: ConflictRecord;
};

/** What the server said about a command it refused, exactly as it said it. */
type ServerError = { readonly code: string; readonly message: string } & Readonly<
  Record<string, unknown>
>;

/**
 * A command that cannot be sent as it is. A `conflict` is a change someone else made to what
 * the command builds on; a `rejected` command was refused as it stands. Its proposal is the
 * command itself, kept untouched.
 */
type ConflictRecord = {
  readonly kind: "conflict" | "rejected";
  readonly status?: number;
  readonly error: ServerError;
};

/**
 * What the server last told this device about a game: its plays, the game revision they belong
 * to, and the opaque cursor to resume reading changes from. Kept apart from the local revisions.
 */
type StoredServerState = {
  readonly gameId: string;
  readonly cursor: string;
  readonly gameRevision: number;
  readonly plays: readonly PlayRevision[];
};

/** What the server answered for an accepted command. */
type Acknowledgment = {
  readonly status: number;
  /** The game revision the command committed at, from `X-Game-Revision`. */
  readonly gameRevision: number;
  /**
   * Set when the command committed after a revision the client has not seen. The command stays
   * acknowledged, but nothing after it is sent until those changes are applied.
   */
  readonly gap?: true;
};

/**
 * The local database: prepared games, every play revision, and the outbox of pending commands.
 * See docs/technical/synchronization.md, "Local-first flow".
 */
class CaptureDatabase extends Dexie {
  readonly games: Table<StoredGame, string>;
  readonly revisions: Table<StoredRevision, [string, number]>;
  readonly outbox: Table<StoredCommand, string>;
  readonly serverState: Table<StoredServerState, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      games: "gameId",
      revisions: "[playId+revision], gameId",
      outbox: "commandId, gameId",
    });
    this.version(2).stores({ serverState: "gameId" });
    this.games = this.table("games");
    this.revisions = this.table("revisions");
    this.outbox = this.table("outbox");
    this.serverState = this.table("serverState");
  }
}

export type CaptureStoreOptions = {
  readonly databaseName: string;
  readonly deviceId: string;
  /** Client-generated; distinct from every play ID. */
  readonly newCommandId: () => string;
  /** The client timestamp of a command, as an ISO 8601 string. */
  readonly now: () => string;
};

/** A command not yet acknowledged, with the request it is sent with once that is fixed. */
type PendingEntry = {
  readonly command: CaptureCommand;
  readonly request?: PlayRequest;
};

export type CaptureStore = {
  readonly database: CaptureDatabase;
  readonly prepareGame: (gamePackage: GamePackage) => Promise<void>;
  readonly loadGamePackage: (gameId: string) => Promise<GamePackage | undefined>;
  /** Restores a prepared game, or `undefined` when it was never prepared. */
  readonly openCaptureService: (gameId: string) => Promise<CaptureService | undefined>;
  /** `undefined` for a game that was never prepared. */
  readonly getCaptureStatus: (gameId: string) => Promise<CaptureStatus | undefined>;
  /** Ends live capture; revisions and pending commands are kept, and review stays available. */
  readonly closeCapture: (gameId: string) => Promise<CloseResult>;
  /** The unique uncertain plays; a play counts while its latest command is not acknowledged. */
  readonly getUncertaintySummary: (gameId: string) => Promise<UncertaintySummary>;
  /** Commands not yet acknowledged, in causal (local sequence) order. */
  readonly listPendingCommands: (gameId: string) => Promise<readonly CaptureCommand[]>;
  /** The pending commands of a game in causal order, with their fixed requests. */
  readonly listPendingEntries: (gameId: string) => Promise<readonly PendingEntry[]>;
  /**
   * Fixes the request a pending command is sent with, unless another run fixed one first. It
   * returns the request in force, which is the one to send.
   */
  readonly setCommandRequest: (commandId: string, request: PlayRequest) => Promise<PlayRequest>;
  /** The server state last stored for a game, or `undefined` before the first snapshot. */
  readonly getServerState: (gameId: string) => Promise<StoredServerState | undefined>;
  /** Replaces the server state of a game in one write. */
  readonly saveServerState: (state: StoredServerState) => Promise<void>;
  /**
   * Clears the gaps that the stored server state now covers, so their dependents can be sent. A
   * gap is covered when the stored game revision, not one that a response merely reported,
   * reaches its acknowledged revision. Nothing is cleared while a recovered change conflicts
   * with a pending correction: the server holds a later revision of the play than it expected.
   */
  readonly resolveCoveredGaps: (gameId: string) => Promise<void>;
  /** Keeps a command that cannot be sent, with the explanation; it leaves the pending queue. */
  readonly recordConflict: (commandId: string, conflict: ConflictRecord) => Promise<void>;
  /** The commands kept as conflicts, in causal order, each with its explanation. */
  readonly listConflicts: (
    gameId: string,
  ) => Promise<readonly { readonly command: CaptureCommand; readonly conflict: ConflictRecord }[]>;
  /** Whether a command of the game is kept as a conflict; nothing is sent while one is. */
  readonly hasOpenConflict: (gameId: string) => Promise<boolean>;
  /** The sync state of each play that has a command, from its latest command. */
  readonly listSyncStates: (gameId: string) => Promise<Readonly<Record<string, SyncState>>>;
  /** Whether a write was acknowledged across a revision gap that has not been resolved. */
  readonly hasOpenGap: (gameId: string) => Promise<boolean>;
  /**
   * The game revision of the last write the server acknowledged at the revision the client
   * expected, or 0 when none was; the base that the next command is known to follow.
   */
  readonly getVerifiedRevision: (gameId: string) => Promise<number>;
  /** Records the server's answer to a command, which is then no longer pending. */
  readonly acknowledgeCommand: (commandId: string, acknowledgment: Acknowledgment) => Promise<void>;
  readonly close: () => void;
};

type CloseResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: "write_failed" | "game_not_found" };

type WriteResult = { readonly ok: true } | { readonly ok: false; readonly code: "write_failed" };

const revisionKey = ({ playId, revision }: PlayRevision): string => `${playId}:${revision}`;

/** What this device knows of a game, read from the local database. */
type GameState = {
  readonly history: readonly PlayRevision[];
  readonly reasons: ReadonlyMap<string, string>;
  readonly current: readonly PlayRevision[];
  /** The causal position that the next command of the game takes. */
  readonly nextLocalSequence: number;
  /** The game revision of the server state that the device has caught up to, or 0. */
  readonly serverRevision: number;
};

type Rejection = {
  readonly ok: false;
  readonly code: "play_not_found" | "play_changed";
};

type Planned =
  | {
      readonly kind: "write";
      readonly play: PlayRevision;
      readonly reason?: string;
      readonly command: CaptureCommand;
    }
  | { readonly kind: "reject"; readonly code: "play_not_found" | "play_changed" };

const createService = async (
  database: CaptureDatabase,
  options: CaptureStoreOptions,
  gamePackage: GamePackage,
  ruleset: Ruleset,
): Promise<CaptureService> => {
  const { setup, gameRevision } = gamePackage;
  const { gameId } = setup;
  const validation = { fieldLength: ruleset.fieldLength };

  /**
   * Reads the game from the database. The server's plays join the local ones without being
   * copied into them, and a revision that both hold counts once. Sequences and play IDs are
   * taken from here, inside the write that uses them, because another tab writes to the same
   * database.
   */
  const readState = async (): Promise<GameState> => {
    const rows = await database.revisions.where("gameId").equals(gameId).toArray();
    const history: PlayRevision[] = rows.map(({ play }) => play);
    const known = new Set(history.map(revisionKey));
    const serverState = await database.serverState.get(gameId);
    for (const play of serverState?.plays ?? []) {
      if (!known.has(revisionKey(play))) {
        history.push(play);
      }
    }
    const sequences = (await database.outbox.where("gameId").equals(gameId).toArray()).map(
      ({ localSequence }) => localSequence,
    );
    return {
      history,
      reasons: new Map(
        rows.flatMap(({ playId, revision, reason }): [string, string][] =>
          reason === undefined ? [] : [[`${playId}:${revision}`, reason]],
        ),
      ),
      current: selectCurrentPlays(history),
      nextLocalSequence: Math.max(0, ...sequences) + 1,
      serverRevision: serverState?.gameRevision ?? 0,
    };
  };

  // Keep the last listed plays and the operator's own writes as the basis for corrections.
  let shown = (await readState()).current;

  /** Appends after the last known play without reusing a local or server play ID. */
  const newPlay = (known: GameState, observation: PlayRevision["observation"]): PlayRevision => {
    const prefix = `${gameId}-play-`;
    let highest = known.history.length;
    for (const { playId } of known.history) {
      if (playId.startsWith(prefix)) {
        const sequence = Number(playId.slice(prefix.length));
        if (Number.isSafeInteger(sequence)) {
          highest = Math.max(highest, sequence);
        }
      }
    }
    const play = newPlayRevision(gameId, highest + 1, observation);
    const last = known.current.at(-1);
    return last === undefined || play.orderKey > last.orderKey
      ? play
      : { ...play, orderKey: `${last.orderKey}~` };
  };

  /**
   * The envelope of a new command. It builds on the game revision of the server state that the
   * device has caught up to, when that is newer than the prepared package, as it stands when
   * the command is captured; commands captured earlier keep the revision they were captured at.
   */
  const envelope = (known: GameState, playId: string) => ({
    commandId: options.newCommandId(),
    target: { gameId, playId },
    diagnostics: { deviceId: options.deviceId, localSequence: known.nextLocalSequence },
    clientTimestamp: options.now(),
    expectedGameRevision: Math.max(gameRevision, known.serverRevision),
  });

  /** Plans a write from the state read inside its transaction, then writes it. */
  const write = async (plan: (known: GameState) => Planned): Promise<WriteResult | Rejection> => {
    let committed: Planned;
    try {
      committed = await database.transaction(
        "rw",
        database.revisions,
        database.outbox,
        database.serverState,
        async () => {
          const planned = plan(await readState());
          if (planned.kind === "reject") {
            return planned;
          }
          const { play, reason, command } = planned;
          await database.revisions.add({
            gameId,
            playId: play.playId,
            revision: play.revision,
            play,
            ...(reason === undefined ? {} : { reason }),
          });
          await database.outbox.add({
            commandId: command.commandId,
            gameId,
            localSequence: command.diagnostics.localSequence,
            command,
          });
          return planned;
        },
      );
    } catch {
      return { ok: false, code: "write_failed" };
    }
    if (committed.kind === "reject") {
      return { ok: false, code: committed.code };
    }
    shown = selectCurrentPlays([...shown, committed.play]);
    return { ok: true };
  };

  return {
    savePlay: async (draft: PlayDraft) => {
      if ((await database.games.get(gameId))?.captureStatus === "closed") {
        return { ok: false, code: "capture_closed" };
      }
      const result = createPlayObservation(draft, validation);
      if (!result.ok) {
        return result;
      }
      const written = await write((known) => {
        const play = newPlay(known, result.observation);
        return {
          kind: "write",
          play,
          command: {
            ...envelope(known, play.playId),
            schemaVersion: 1,
            commandType: "save_play",
            payload: { play },
          },
        };
      });
      return written.ok ? written : { ok: false, code: "write_failed" };
    },
    correctPlay: async (playId, draft, reason, expectedRevision) => {
      const trimmedReason = reason.trim();
      if (trimmedReason === "") {
        return { ok: false, code: "reason_required" };
      }
      const result = createPlayObservation(draft, validation);
      if (!result.ok) {
        return result;
      }
      return write((known) => {
        const play = known.current.find((candidate) => candidate.playId === playId);
        if (play === undefined) {
          return { kind: "reject", code: "play_not_found" };
        }
        const seen =
          expectedRevision ?? shown.find((candidate) => candidate.playId === playId)?.revision;
        if (seen !== undefined && seen !== play.revision) {
          return { kind: "reject", code: "play_changed" };
        }
        const corrected = correctedRevision(play, result.observation);
        return {
          kind: "write",
          play: corrected,
          reason: trimmedReason,
          command: {
            ...envelope(known, playId),
            schemaVersion: 1,
            commandType: "correct_play",
            expectedPlayRevision: play.revision,
            payload: { play: corrected, reason: trimmedReason },
          },
        };
      });
    },
    listPlays: async () => {
      shown = (await readState()).current;
      return shown;
    },
    listRevisions: async (playId): Promise<readonly RevisionEntry[]> => {
      const { history, reasons } = await readState();
      return history
        .filter((revision) => revision.playId === playId)
        .sort((a, b) => a.revision - b.revision)
        .map((revision) => {
          const reason = reasons.get(`${revision.playId}:${revision.revision}`);
          return reason === undefined ? revision : { ...revision, reason };
        });
    },
    getProjection: async () => {
      const { current } = await readState();
      return calculateGame({ setup, plays: current }, ruleset);
    },
  };
};

/** Opens (and creates, when new) the local capture database. */
export const openCaptureStore = async (options: CaptureStoreOptions): Promise<CaptureStore> => {
  const database = new CaptureDatabase(options.databaseName);
  await database.open();

  const loadGamePackage = async (gameId: string) => (await database.games.get(gameId))?.gamePackage;

  /** An unresolved conflict takes precedence; otherwise the latest command determines the state. */
  const syncStatesOf = async (gameId: string): Promise<Readonly<Record<string, SyncState>>> => {
    const rows = await database.outbox.where("gameId").equals(gameId).sortBy("localSequence");
    const states = new Map<string, SyncState>();
    for (const { command, request, acknowledgment, conflict } of rows) {
      const { playId } = command.target;
      if (conflict !== undefined) {
        states.set(playId, "conflict");
      } else if (states.get(playId) !== "conflict") {
        const unacknowledged = request === undefined ? "local" : "pending";
        states.set(playId, acknowledgment === undefined ? unacknowledged : "synced");
      }
    }
    return Object.fromEntries(states);
  };

  /** Commands the server has not accepted yet, in causal (local sequence) order. */
  const pendingRows = async (gameId: string) =>
    (await database.outbox.where("gameId").equals(gameId).sortBy("localSequence")).filter(
      ({ acknowledgment, conflict }) => acknowledgment === undefined && conflict === undefined,
    );

  return {
    database,
    prepareGame: async (gamePackage) => {
      await database.games.put({ gameId: gamePackage.setup.gameId, gamePackage });
    },
    loadGamePackage,
    openCaptureService: async (gameId) => {
      const gamePackage = await loadGamePackage(gameId);
      const ruleset =
        gamePackage === undefined ? undefined : findRuleset(gamePackage.setup.versions.ruleset);
      return gamePackage === undefined || ruleset === undefined
        ? undefined
        : createService(database, options, gamePackage, ruleset);
    },
    getCaptureStatus: async (gameId) => {
      const stored = await database.games.get(gameId);
      return stored === undefined ? undefined : (stored.captureStatus ?? "open");
    },
    closeCapture: async (gameId) => {
      const stored = await database.games.get(gameId);
      if (stored === undefined) {
        return { ok: false, code: "game_not_found" };
      }
      try {
        await database.games.put({ ...stored, captureStatus: "closed" });
      } catch {
        return { ok: false, code: "write_failed" };
      }
      return { ok: true };
    },
    getUncertaintySummary: async (gameId) => {
      const gamePackage = await loadGamePackage(gameId);
      const ruleset =
        gamePackage === undefined ? undefined : findRuleset(gamePackage.setup.versions.ruleset);
      if (gamePackage === undefined || ruleset === undefined) {
        return summarizeUncertainty({ plays: [], issues: [], deliveryStates: [] });
      }
      const rows = await database.revisions.where("gameId").equals(gameId).toArray();
      const plays = selectCurrentPlays(rows.map(({ play }) => play));
      const states = await syncStatesOf(gameId);
      return summarizeUncertainty({
        plays,
        issues: calculateGame({ setup: gamePackage.setup, plays }, ruleset).issues,
        deliveryStates: Object.entries(states).map(([playId, status]) => ({ playId, status })),
      });
    },
    listPendingCommands: async (gameId) =>
      (await pendingRows(gameId)).map(({ command }) => command),
    listPendingEntries: async (gameId) =>
      (await pendingRows(gameId)).map(({ command, request }) =>
        request === undefined ? { command } : { command, request },
      ),
    getServerState: (gameId) => database.serverState.get(gameId),
    saveServerState: async (state) => {
      await database.serverState.put(state);
    },
    resolveCoveredGaps: (gameId) =>
      database.transaction("rw", database.outbox, database.serverState, async () => {
        const state = await database.serverState.get(gameId);
        if (state === undefined) {
          return;
        }
        const rows = await database.outbox.where("gameId").equals(gameId).toArray();
        const serverPlays = new Map(state.plays.map((play) => [play.playId, play]));
        let blocked = rows.some(({ conflict }) => conflict !== undefined);
        for (const { commandId, acknowledgment, conflict, request, command } of rows) {
          // A correction that was never sent and now builds on an outdated play becomes a
          // conflict. A command that was sent has its request replayed, and the server decides.
          const stale =
            acknowledgment === undefined && conflict === undefined && request === undefined
              ? staleCorrectionOf(command, serverPlays)
              : undefined;
          if (stale !== undefined) {
            await database.outbox.update(commandId, { conflict: stale });
            blocked = true;
          }
        }
        if (blocked) {
          return;
        }
        for (const { commandId, acknowledgment } of rows) {
          if (acknowledgment?.gap === true && acknowledgment.gameRevision <= state.gameRevision) {
            await database.outbox.update(commandId, {
              acknowledgment: {
                status: acknowledgment.status,
                gameRevision: acknowledgment.gameRevision,
              },
            });
          }
        }
      }),
    recordConflict: async (commandId, conflict) => {
      await database.outbox.update(commandId, { conflict });
    },
    listConflicts: async (gameId) =>
      (await database.outbox.where("gameId").equals(gameId).sortBy("localSequence")).flatMap(
        ({ command, conflict }) => (conflict === undefined ? [] : [{ command, conflict }]),
      ),
    hasOpenConflict: async (gameId) =>
      (await database.outbox.where("gameId").equals(gameId).toArray()).some(
        ({ conflict }) => conflict !== undefined,
      ),
    listSyncStates: syncStatesOf,
    hasOpenGap: async (gameId) =>
      (await database.outbox.where("gameId").equals(gameId).toArray()).some(
        ({ acknowledgment }) => acknowledgment?.gap === true,
      ),
    getVerifiedRevision: async (gameId) =>
      (await database.outbox.where("gameId").equals(gameId).toArray()).reduce(
        (highest, { acknowledgment }) =>
          acknowledgment === undefined || acknowledgment.gap === true
            ? highest
            : Math.max(highest, acknowledgment.gameRevision),
        0,
      ),
    acknowledgeCommand: async (commandId, acknowledgment) => {
      await database.outbox.update(commandId, { acknowledgment });
    },
    setCommandRequest: (commandId, request) =>
      database.transaction("rw", database.outbox, async () => {
        const stored = (await database.outbox.get(commandId))?.request;
        if (stored !== undefined) {
          return stored;
        }
        await database.outbox.update(commandId, { request });
        return request;
      }),
    close: () => database.close(),
  };
};
