import { integer, jsonb, pgTable, primaryKey, text } from "drizzle-orm/pg-core";

export const games = pgTable("games", {
  gameId: text("game_id").primaryKey(),
  revision: integer("revision").notNull(),
});

const playColumns = () => ({
  // No foreign key: drizzle-kit qualifies references with "public", which breaks the
  // per-test schemas. See docs/archive/spike-postgres-access.md.
  gameId: text("game_id").notNull(),
  playId: text("play_id").notNull(),
  orderKey: text("order_key").notNull(),
  revision: integer("revision").notNull(),
  payloadVersion: integer("payload_version").notNull(),
  captureCompleteness: text("capture_completeness").notNull(),
  reviewStatus: text("review_status").notNull(),
  // Typed as unknown on purpose: rows are validated with @stats/contracts when read.
  observation: jsonb("observation").notNull(),
});

/** Current revision of each play. */
export const plays = pgTable("plays", playColumns(), (table) => [
  primaryKey({ columns: [table.gameId, table.playId] }),
]);

/** Every retained revision, including the current one. */
export const playRevisions = pgTable("play_revisions", playColumns(), (table) => [
  primaryKey({ columns: [table.gameId, table.playId, table.revision] }),
]);

export const commandReceipts = pgTable("command_receipts", {
  commandId: text("command_id").primaryKey(),
  contentHash: text("content_hash").notNull(),
  gameRevision: integer("game_revision").notNull(),
});
