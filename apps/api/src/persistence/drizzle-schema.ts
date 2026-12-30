import { sql } from "drizzle-orm";
import { check, integer, jsonb, pgTable, primaryKey, text, unique } from "drizzle-orm/pg-core";

/**
 * A game and its revision. The prepared setup is relational: teams by ID, the starting context,
 * and the version references. Setup columns are null for a game created without a package, and
 * are either all set or all null. See docs/technical/architecture.md, "Data and computation".
 *
 * Foreign keys: `home_team_id` and `away_team_id` reference `teams`, and `roster_entries`
 * references `games` and `teams`. They are created by the custom migration
 * `0002_integrity_rules.sql` and are not declared here, because drizzle-kit would generate them
 * qualified with "public" (ADR-004). Do not declare them without checking that.
 *
 * A roster entry must name the home or away team of its game. A foreign key cannot say that,
 * so the same migration adds triggers on `roster_entries` and on the teams of `games`. Replace
 * a game's roster before changing its teams.
 */
export const games = pgTable(
  "games",
  {
    gameId: text("game_id").primaryKey(),
    revision: integer("revision").notNull(),
    /**
     * The first cursor that changes can be read from: the game revision at which the game was
     * created or prepared, or at which this column was added. A cursor below it is not served.
     */
    changesFromRevision: integer("changes_from_revision").notNull(),
    homeTeamId: text("home_team_id"),
    awayTeamId: text("away_team_id"),
    startingPossession: text("starting_possession"),
    startingBallSide: text("starting_ball_side"),
    /** Null when the ball starts at midfield. */
    startingBallYardLine: integer("starting_ball_yard_line"),
    rulesetVersion: text("ruleset_version"),
    statisticalPolicyVersion: text("statistical_policy_version"),
  },
  (table) => [
    check(
      "games_setup_complete",
      sql`num_nulls(${table.homeTeamId}, ${table.awayTeamId}, ${table.startingPossession}, ${table.startingBallSide}, ${table.rulesetVersion}, ${table.statisticalPolicyVersion}) IN (0, 6)`,
    ),
  ],
);

/** Teams are shared by the games they play in. */
export const teams = pgTable("teams", {
  teamId: text("team_id").primaryKey(),
  name: text("name").notNull(),
});

/** One player on a team's roster for a game, in roster order. */
export const rosterEntries = pgTable(
  "roster_entries",
  {
    gameId: text("game_id").notNull(),
    teamId: text("team_id").notNull(),
    playerId: text("player_id").notNull(),
    position: integer("position").notNull(),
    jerseyNumber: integer("jersey_number").notNull(),
    displayName: text("display_name"),
    playingPosition: text("playing_position"),
  },
  (table) => [
    primaryKey({ columns: [table.gameId, table.teamId, table.playerId] }),
    unique("roster_entries_jersey_unique").on(table.gameId, table.teamId, table.jerseyNumber),
  ],
);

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

/**
 * Every retained revision, including the current one. `gameRevision` is the game revision of the
 * command that wrote it, so changes can be read in game revision order. It is null for revisions
 * written before it was recorded; their game revision cannot be recovered.
 */
export const playRevisions = pgTable(
  "play_revisions",
  { ...playColumns(), gameRevision: integer("game_revision") },
  (table) => [primaryKey({ columns: [table.gameId, table.playId, table.revision] })],
);

export const commandReceipts = pgTable("command_receipts", {
  commandId: text("command_id").primaryKey(),
  contentHash: text("content_hash").notNull(),
  gameRevision: integer("game_revision").notNull(),
});
