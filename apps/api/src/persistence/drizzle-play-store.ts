import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { GamePackage } from "@stats/contracts";
import type { PlayRevision } from "@stats/domain";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import {
  commandReceipts,
  games,
  playRevisions,
  plays,
  rosterEntries,
  teams,
} from "./drizzle-schema";
import type {
  AcceptedResult,
  AppendPlayCommand,
  AppendPlayResult,
  CorrectPlayCommand,
  CorrectPlayResult,
  GameChanges,
  GameSnapshot,
  PlayStoreFactory,
  PlayStoreHooks,
} from "./play-store";
import { parseStoredGame, rosterRowsOf, setupColumnsOf, storedSetupOf } from "./stored-game";
import { commandHash, parseStoredPlay, receiptCheck } from "./stored-play";
import type { ReceiptCheck } from "./stored-play";

/** `apps/api/drizzle`, found from `src/persistence` in the source tree and from `dist` in the build. */
const migrationsFolder =
  ["../../drizzle", "../drizzle"]
    .map((path) => fileURLToPath(new URL(path, import.meta.url)))
    .find((folder) => existsSync(folder)) ??
  fileURLToPath(new URL("../../drizzle", import.meta.url));

type Database = NodePgDatabase;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type StoredPlay = typeof plays.$inferSelect;

const toRow = (gameId: string, play: PlayRevision): StoredPlay => ({
  gameId,
  playId: play.playId,
  orderKey: play.orderKey,
  revision: play.revision,
  payloadVersion: play.payloadVersion,
  captureCompleteness: play.captureCompleteness,
  reviewStatus: play.reviewStatus,
  observation: play.observation,
});

const checkReceipt = async (
  tx: Transaction,
  commandId: string,
  hash: string,
): Promise<ReceiptCheck> => {
  const [receipt] = await tx
    .select()
    .from(commandReceipts)
    .where(eq(commandReceipts.commandId, commandId));
  return receiptCheck(receipt, hash);
};

const writeRevision = async (
  tx: Transaction,
  hooks: PlayStoreHooks,
  commandId: string,
  hash: string,
  gameRevision: number,
): Promise<AcceptedResult> => {
  await hooks.beforeReceiptWrite?.();
  await tx.insert(commandReceipts).values({ commandId, contentHash: hash, gameRevision });
  return { kind: "accepted", gameRevision };
};

const appendPlay = (
  db: Database,
  hooks: PlayStoreHooks,
  command: AppendPlayCommand,
): Promise<AppendPlayResult> =>
  db.transaction(async (tx) => {
    const hash = commandHash("append", command);
    const receipt = await checkReceipt(tx, command.commandId, hash);
    if (receipt.kind !== "new") {
      return receipt;
    }
    const gameRevision = command.expectedGameRevision + 1;
    const updated = await tx
      .update(games)
      .set({ revision: gameRevision })
      .where(
        and(eq(games.gameId, command.gameId), eq(games.revision, command.expectedGameRevision)),
      )
      .returning({ revision: games.revision });
    if (updated.length === 0) {
      const [game] = await tx
        .select({ revision: games.revision })
        .from(games)
        .where(eq(games.gameId, command.gameId));
      if (game === undefined) {
        throw new Error(`Unknown game ${command.gameId}`);
      }
      return { kind: "conflict", current: { gameRevision: game.revision } };
    }
    const row = toRow(command.gameId, command.play);
    await tx.insert(plays).values(row);
    await tx.insert(playRevisions).values({ ...row, gameRevision });
    return writeRevision(tx, hooks, command.commandId, hash, gameRevision);
  });

const correctPlay = (
  db: Database,
  hooks: PlayStoreHooks,
  command: CorrectPlayCommand,
): Promise<CorrectPlayResult> =>
  db.transaction(async (tx) => {
    const hash = commandHash("correct", command);
    const receipt = await checkReceipt(tx, command.commandId, hash);
    if (receipt.kind !== "new") {
      return receipt;
    }
    const row = toRow(command.gameId, command.play);
    const updated = await tx
      .update(plays)
      .set(row)
      .where(
        and(
          eq(plays.gameId, command.gameId),
          eq(plays.playId, command.play.playId),
          eq(plays.revision, command.expectedPlayRevision),
        ),
      )
      .returning({ playId: plays.playId });
    if (updated.length === 0) {
      const [current] = await tx
        .select()
        .from(plays)
        .where(and(eq(plays.gameId, command.gameId), eq(plays.playId, command.play.playId)));
      if (current === undefined) {
        throw new Error(`Unknown play ${command.play.playId} in game ${command.gameId}`);
      }
      return { kind: "conflict", current: parseStoredPlay(current) };
    }
    const [game] = await tx
      .select({ revision: games.revision })
      .from(games)
      .where(eq(games.gameId, command.gameId))
      .for("update");
    if (game === undefined) {
      throw new Error(`Unknown game ${command.gameId}`);
    }
    const gameRevision = game.revision + 1;
    await tx.insert(playRevisions).values({ ...row, gameRevision });
    await tx.update(games).set({ revision: gameRevision }).where(eq(games.gameId, command.gameId));
    return writeRevision(tx, hooks, command.commandId, hash, gameRevision);
  });

/** A new game starts at the package's revision; an existing one keeps its current revision. */
const prepareGame = (db: Database, gamePackage: GamePackage): Promise<void> =>
  db.transaction(async (tx) => {
    const { gameId, home, away } = gamePackage.setup;
    // The old roster goes first: the game's teams may change, and a roster may only name them.
    await tx.delete(rosterEntries).where(eq(rosterEntries.gameId, gameId));
    for (const team of [home, away]) {
      await tx
        .insert(teams)
        .values({ teamId: team.id, name: team.name })
        .onConflictDoUpdate({ target: teams.teamId, set: { name: team.name } });
    }
    const setup = setupColumnsOf(gamePackage);
    await tx
      .insert(games)
      .values({
        gameId,
        revision: gamePackage.gameRevision,
        changesFromRevision: gamePackage.gameRevision,
        ...setup,
      })
      .onConflictDoUpdate({ target: games.gameId, set: setup });
    const roster = rosterRowsOf(gamePackage);
    if (roster.length > 0) {
      await tx.insert(rosterEntries).values(roster);
    }
  });

const loadGamePackage = async (
  db: Pick<Database, "select">,
  gameId: string,
): Promise<GamePackage | undefined> => {
  const [game] = await db.select().from(games).where(eq(games.gameId, gameId));
  const setup = game === undefined ? undefined : storedSetupOf(game);
  if (game === undefined || setup === undefined) {
    return undefined;
  }
  const [teamRows, roster] = await Promise.all([
    db
      .select()
      .from(teams)
      .where(inArray(teams.teamId, [setup.homeTeamId, setup.awayTeamId])),
    db.select().from(rosterEntries).where(eq(rosterEntries.gameId, gameId)),
  ]);
  return parseStoredGame(game, setup, teamRows, roster);
};

/** REPEATABLE READ: every query of the transaction sees the state of its first one. */
const snapshot = (db: Database, gameId: string): Promise<GameSnapshot | undefined> =>
  db.transaction(
    async (tx) => {
      const gamePackage = await loadGamePackage(tx, gameId);
      if (gamePackage === undefined) {
        return undefined;
      }
      const rows = await tx
        .select()
        .from(plays)
        .where(eq(plays.gameId, gameId))
        .orderBy(asc(plays.orderKey), asc(plays.playId));
      return { gamePackage, plays: rows.map(parseStoredPlay) };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );

const changesAfter = (
  db: Database,
  gameId: string,
  afterRevision: number,
): Promise<GameChanges | undefined> =>
  db.transaction(
    async (tx) => {
      const gamePackage = await loadGamePackage(tx, gameId);
      if (gamePackage === undefined) {
        return undefined;
      }
      const [game] = await tx
        .select({ firstSupported: games.changesFromRevision })
        .from(games)
        .where(eq(games.gameId, gameId));
      if (
        game === undefined ||
        afterRevision < game.firstSupported ||
        afterRevision > gamePackage.gameRevision
      ) {
        return { kind: "expired", gamePackage };
      }
      const rows = await tx
        .select()
        .from(playRevisions)
        .where(and(eq(playRevisions.gameId, gameId), gt(playRevisions.gameRevision, afterRevision)))
        .orderBy(asc(playRevisions.gameRevision));
      return {
        kind: "changes",
        gamePackage,
        changes: rows.flatMap((row) =>
          row.gameRevision === null
            ? []
            : [{ gameRevision: row.gameRevision, play: parseStoredPlay(row) }],
        ),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );

/**
 * PlayStore on Drizzle ORM and node-postgres, working in the given schema. Migrations are
 * generated by drizzle-kit into apps/api/drizzle and tracked in that same schema.
 */
export const createDrizzlePlayStore: PlayStoreFactory = (database, hooks = {}) => {
  const pool = new Pool({
    connectionString: database.url,
    options: `-c search_path=${database.schema}`,
  });
  const db = drizzle({ client: pool });
  return {
    store: {
      migrate: () => migrate(db, { migrationsFolder, migrationsSchema: database.schema }),
      createGame: async (gameId) => {
        await db.insert(games).values({ gameId, revision: 0, changesFromRevision: 0 });
      },
      prepareGame: (gamePackage) => prepareGame(db, gamePackage),
      loadGamePackage: (gameId) => loadGamePackage(db, gameId),
      appendPlay: (command) => appendPlay(db, hooks, command),
      correctPlay: (command) => correctPlay(db, hooks, command),
      snapshot: (gameId) => snapshot(db, gameId),
      changesAfter: (gameId, afterRevision) => changesAfter(db, gameId, afterRevision),
      currentLog: async (gameId) =>
        (
          await db
            .select()
            .from(plays)
            .where(eq(plays.gameId, gameId))
            .orderBy(asc(plays.orderKey), asc(plays.playId))
        ).map(parseStoredPlay),
      history: async (gameId) =>
        (
          await db
            .select()
            .from(playRevisions)
            .where(eq(playRevisions.gameId, gameId))
            .orderBy(asc(playRevisions.orderKey), asc(playRevisions.revision))
        ).map(parseStoredPlay),
    },
    close: () => pool.end(),
  };
};
