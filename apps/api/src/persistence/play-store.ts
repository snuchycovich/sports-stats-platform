import type { GamePackage } from "@stats/contracts";
import type { PlayRevision } from "@stats/domain";

/**
 * Appends a new play to a game's ordered log, at the game revision the client last saw.
 * See docs/technical/synchronization.md, "Server transaction and idempotency".
 */
export type AppendPlayCommand = {
  readonly commandId: string;
  readonly gameId: string;
  readonly expectedGameRevision: number;
  readonly play: PlayRevision;
};

/**
 * Replaces the current revision of a play, at the play revision the client last saw. The
 * previous revision is retained as history. The reason takes part in the command's fingerprint,
 * so a retry that changes it is a reused command ID.
 * See docs/technical/synchronization.md, "Server transaction and idempotency".
 */
export type CorrectPlayCommand = {
  readonly commandId: string;
  readonly gameId: string;
  readonly expectedPlayRevision: number;
  readonly play: PlayRevision;
  readonly reason: string;
};

/** The change was stored with its retained revision and command receipt in one transaction. */
export type AcceptedResult = { readonly kind: "accepted"; readonly gameRevision: number };

/**
 * Outcome of a command. A repeated command ID with identical content returns the recorded
 * result; the same ID with different content is rejected; a stale expected revision is a
 * conflict carrying the current state, and nothing is written.
 * See docs/adr/ADR-001-choix-techniques-plateforme-statistiques.md, "Idempotent offline
 * synchronization".
 */
type CommandResult<Current> =
  | AcceptedResult
  | { readonly kind: "duplicate"; readonly recorded: AcceptedResult }
  | { readonly kind: "rejected_reused_id" }
  | { readonly kind: "conflict"; readonly current: Current };

export type AppendPlayResult = CommandResult<{ readonly gameRevision: number }>;

/** A correction conflict carries the play's current revision. */
export type CorrectPlayResult = CommandResult<PlayRevision>;

/**
 * Server persistence of games, the current play log, retained revisions, and command receipts.
 * Structural fields are relational columns; the observation is a versioned JSONB payload.
 * See docs/technical/architecture.md, "Data and computation".
 */
export type PlayStore = {
  /** Creates the tables in the store's schema; running it again changes nothing. */
  readonly migrate: () => Promise<void>;
  /** Creates a game at revision 0. */
  readonly createGame: (gameId: string) => Promise<void>;
  /**
   * Stores a game's setup in relational rows. A new game starts at the package's revision; a
   * game already stored keeps its current revision and gets the new setup.
   */
  readonly prepareGame: (gamePackage: GamePackage) => Promise<void>;
  /**
   * The stored package of a prepared game, validated with the shared contract; `undefined`
   * when the game is unknown or was created without a setup.
   */
  readonly loadGamePackage: (gameId: string) => Promise<GamePackage | undefined>;
  readonly appendPlay: (command: AppendPlayCommand) => Promise<AppendPlayResult>;
  readonly correctPlay: (command: CorrectPlayCommand) => Promise<CorrectPlayResult>;
  /**
   * The package and current plays of a game, read in one transaction so that the revision is
   * the one the plays belong to; `undefined` when the game has no stored package.
   */
  readonly snapshot: (gameId: string) => Promise<GameSnapshot | undefined>;
  /**
   * The changes committed after `afterRevision`, ordered by game revision, read in one
   * transaction with the package they belong to; `undefined` when the game has no stored
   * package. A revision below the game's first supported one, or ahead of its current one, is
   * expired. Legacy play revisions, written without a game revision, are never returned.
   */
  readonly changesAfter: (
    gameId: string,
    afterRevision: number,
  ) => Promise<GameChanges | undefined>;
  /** Current revision of each play, ordered by `orderKey`. */
  readonly currentLog: (gameId: string) => Promise<readonly PlayRevision[]>;
  /** Every retained revision, ordered by `orderKey`, then revision. */
  readonly history: (gameId: string) => Promise<readonly PlayRevision[]>;
};

/** A game's package and its current plays, read from one consistent database state. */
export type GameSnapshot = {
  /** Its `gameRevision` is the revision of the state the plays belong to. */
  readonly gamePackage: GamePackage;
  /** Current revision of each play, ordered by `orderKey`. */
  readonly plays: readonly PlayRevision[];
};

/** The effect of one command on a play, at the game revision the command committed at. */
type GameChange = {
  readonly gameRevision: number;
  readonly play: PlayRevision;
};

/**
 * The changes after a game revision, with the package of the state they were read from, or an
 * expired result when the revision is outside what the game can serve: below its first
 * supported revision, or ahead of its current one. Either way the client needs a snapshot.
 */
export type GameChanges =
  | {
      readonly kind: "changes";
      readonly gamePackage: GamePackage;
      /** Ordered by game revision. */
      readonly changes: readonly GameChange[];
    }
  | { readonly kind: "expired"; readonly gamePackage: GamePackage };

/** Test-only hooks for injecting failures inside a command's transaction. */
export type PlayStoreHooks = {
  /** Runs after the play is written and before the command receipt is written. */
  readonly beforeReceiptWrite?: () => void | Promise<void>;
};

/** Connection target: a database URL and the schema the store works in. */
type PlayStoreDatabase = {
  readonly url: string;
  readonly schema: string;
};

/** A store with its own connection pool, closed by the caller. */
export type OpenedPlayStore = {
  readonly store: PlayStore;
  readonly close: () => Promise<void>;
};

export type PlayStoreFactory = (
  database: PlayStoreDatabase,
  hooks?: PlayStoreHooks,
) => OpenedPlayStore;
