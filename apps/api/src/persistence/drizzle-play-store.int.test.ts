import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { GamePackage } from "@stats/contracts";
import type { PlayRevision } from "@stats/domain";
import {
  referenceGameAfterCorrection,
  referenceGameRevisions,
  referenceGameSetup,
} from "@stats/test-fixtures";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { createDrizzlePlayStore } from "./drizzle-play-store";
import type { OpenedPlayStore, PlayStore } from "./play-store";
import { describePlayStoreContract } from "./play-store.contract";
import { describeWithDatabase, useTestDatabase } from "./test-database";

describePlayStoreContract("Drizzle", createDrizzlePlayStore);

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));
const journalPath = (folder: string): string => join(folder, "meta", "_journal.json");

type Journal = { readonly entries: readonly { readonly tag: string }[] };

const readJournal = async (folder: string): Promise<Journal> =>
  JSON.parse(await readFile(journalPath(folder), "utf8"));

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const preparedGame: GamePackage = { setup: referenceGameSetup, gameRevision: 1 };
const { gameId } = referenceGameSetup;

/** One schema per test, created and dropped through the suite's admin connection. */
const useSchemaPerTest = (databaseUrl: string) => {
  const admin = useTestDatabase(databaseUrl);
  let count = 0;
  let schema = "";
  let opened: OpenedPlayStore[] = [];

  beforeEach(async () => {
    count += 1;
    schema = `${admin.schema}_${count}`;
    await admin.pool().query(`CREATE SCHEMA "${schema}"`);
  });

  afterEach(async () => {
    await Promise.all(opened.map((store) => store.close()));
    opened = [];
    await admin.pool().query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  });

  return {
    schema: () => schema,
    /** Opens a store with its own pool in this test's schema; it is closed after the test. */
    open: (): OpenedPlayStore => {
      const created = createDrizzlePlayStore({ url: databaseUrl, schema });
      opened.push(created);
      return created;
    },
    query: async <Row extends object>(sql: string, values: unknown[] = []) =>
      (await admin.pool().query<Row>(sql, values)).rows,
  };
};

describeWithDatabase("Drizzle play store, prepared games", (databaseUrl) => {
  const database = useSchemaPerTest(databaseUrl);
  let store: PlayStore;

  beforeEach(async () => {
    store = database.open().store;
    await store.migrate();
  });

  it("reads a prepared game back after the store is reopened", async () => {
    await store.prepareGame(preparedGame);

    const reopened = database.open().store;

    expect(await reopened.loadGamePackage(gameId)).toStrictEqual(copyOf(preparedGame));
  });

  it("keeps the game ID, teams, rosters, starting context, versions, and initial revision", async () => {
    await store.prepareGame(preparedGame);

    const loaded = await database.open().store.loadGamePackage(gameId);

    expect(loaded?.setup.gameId).toBe(gameId);
    expect(loaded?.setup.home).toStrictEqual(referenceGameSetup.home);
    expect(loaded?.setup.away).toStrictEqual(referenceGameSetup.away);
    expect(loaded?.setup.rosters).toStrictEqual(copyOf(referenceGameSetup.rosters));
    expect(loaded?.setup.startingContext).toStrictEqual(referenceGameSetup.startingContext);
    expect(loaded?.setup.versions.ruleset).toBe("prototype-tackle/0.1.0");
    expect(loaded?.setup.versions.statisticalPolicy).toBe("prototype-rush-pass/0.1.0");
    expect(loaded?.gameRevision).toBe(1);
  });

  it("keeps JSONB for play observations only", async () => {
    const jsonColumns = await database.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name
         FROM information_schema.columns
        WHERE table_schema = $1 AND data_type IN ('json', 'jsonb')
        ORDER BY table_name, column_name`,
      [database.schema()],
    );

    expect(jsonColumns).toStrictEqual([
      { table_name: "play_revisions", column_name: "observation" },
      { table_name: "plays", column_name: "observation" },
    ]);
  });

  it("stores the game, its teams, and its versions in relational columns", async () => {
    await store.prepareGame(preparedGame);

    const schema = database.schema();
    expect(
      await database.query(
        `SELECT game_id, revision, home_team_id, away_team_id, starting_possession,
                starting_ball_side, starting_ball_yard_line, ruleset_version,
                statistical_policy_version
           FROM "${schema}"."games"`,
      ),
    ).toStrictEqual([
      {
        game_id: gameId,
        revision: 1,
        home_team_id: "ref-home",
        away_team_id: "ref-away",
        starting_possession: "home",
        starting_ball_side: "own",
        starting_ball_yard_line: 25,
        ruleset_version: "prototype-tackle/0.1.0",
        statistical_policy_version: "prototype-rush-pass/0.1.0",
      },
    ]);
    expect(
      await database.query(`SELECT team_id, name FROM "${schema}"."teams" ORDER BY team_id`),
    ).toStrictEqual([
      { team_id: "ref-away", name: "Reference Away" },
      { team_id: "ref-home", name: "Reference Home" },
    ]);
  });

  it("stores each roster entry as a row", async () => {
    await store.prepareGame(preparedGame);

    const rows = await database.query(
      `SELECT game_id, team_id, player_id, jersey_number, display_name
         FROM "${database.schema()}"."roster_entries"
        ORDER BY team_id, jersey_number`,
    );

    expect(rows).toStrictEqual([
      {
        game_id: gameId,
        team_id: "ref-away",
        player_id: "away-1",
        jersey_number: 1,
        display_name: null,
      },
      {
        game_id: gameId,
        team_id: "ref-away",
        player_id: "away-12",
        jersey_number: 12,
        display_name: null,
      },
      {
        game_id: gameId,
        team_id: "ref-away",
        player_id: "away-55",
        jersey_number: 55,
        display_name: null,
      },
      {
        game_id: gameId,
        team_id: "ref-home",
        player_id: "home-7",
        jersey_number: 7,
        display_name: "Home quarterback",
      },
      {
        game_id: gameId,
        team_id: "ref-home",
        player_id: "home-22",
        jersey_number: 22,
        display_name: "Home running back",
      },
      {
        game_id: gameId,
        team_id: "ref-home",
        player_id: "home-81",
        jersey_number: 81,
        display_name: "Home receiver 81",
      },
      {
        game_id: gameId,
        team_id: "ref-home",
        player_id: "home-85",
        jersey_number: 85,
        display_name: "Home receiver 85",
      },
    ]);
  });

  it("reads back a midfield start and players without a display name", async () => {
    const midfieldGame: GamePackage = {
      setup: {
        ...referenceGameSetup,
        gameId: "midfield-game",
        startingContext: { possession: "away", ballPosition: { side: "midfield" } },
      },
      gameRevision: 3,
    };
    await store.prepareGame(midfieldGame);

    expect(await database.open().store.loadGamePackage("midfield-game")).toStrictEqual(
      copyOf(midfieldGame),
    );
  });

  it("finds no package for a game that was never prepared", async () => {
    expect(await store.loadGamePackage("unknown-game")).toBeUndefined();
  });

  it("starts the play log at the prepared game revision", async () => {
    await store.prepareGame(preparedGame);
    const [play] = referenceGameAfterCorrection;
    if (play === undefined) {
      throw new Error("The fixture has no plays");
    }

    const result = await store.appendPlay({
      commandId: "append-ref-play-1",
      gameId,
      expectedGameRevision: 1,
      play,
    });

    expect(result).toStrictEqual({ kind: "accepted", gameRevision: 2 });
  });
});

/** A migrations folder holding only the first migration: the schema before this change. */
const createInitialMigrationsFolder = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "stats-migrations-"));
  const journal = await readJournal(migrationsFolder);
  const [initial] = journal.entries;
  if (initial === undefined) {
    throw new Error("The migrations folder has no migration");
  }
  await mkdir(join(folder, "meta"));
  await writeFile(journalPath(folder), JSON.stringify({ ...journal, entries: [initial] }));
  await copyFile(join(migrationsFolder, `${initial.tag}.sql`), join(folder, `${initial.tag}.sql`));
  return folder;
};

const playRow = (play: PlayRevision): readonly unknown[] => [
  play.gameId,
  play.playId,
  play.orderKey,
  play.revision,
  play.payloadVersion,
  play.captureCompleteness,
  play.reviewStatus,
  JSON.stringify(play.observation),
];

const PLAY_COLUMNS =
  "game_id, play_id, order_key, revision, payload_version, capture_completeness, review_status, observation";

const receipts = referenceGameRevisions.map((play, index) => ({
  command_id: `command-${play.playId}-${play.revision}`,
  content_hash: `hash-${index + 1}`,
  game_revision: index + 1,
}));

describeWithDatabase("Drizzle play store migrations", (databaseUrl) => {
  const database = useSchemaPerTest(databaseUrl);
  let initialFolder = "";

  beforeAll(async () => {
    initialFolder = await createInitialMigrationsFolder();
  });

  afterAll(async () => {
    await rm(initialFolder, { recursive: true, force: true });
  });

  /** Builds the existing schema and fills it with a corrected game, as written before. */
  beforeEach(async () => {
    const pool = new Pool({
      connectionString: databaseUrl,
      options: `-c search_path=${database.schema()}`,
    });
    try {
      await migrate(drizzle({ client: pool }), {
        migrationsFolder: initialFolder,
        migrationsSchema: database.schema(),
      });
      await pool.query("INSERT INTO games (game_id, revision) VALUES ($1, $2)", [gameId, 7]);
      for (const play of referenceGameAfterCorrection) {
        await pool.query(
          `INSERT INTO plays (${PLAY_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [...playRow(play)],
        );
      }
      for (const play of referenceGameRevisions) {
        await pool.query(
          `INSERT INTO play_revisions (${PLAY_COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [...playRow(play)],
        );
      }
      for (const receipt of receipts) {
        await pool.query(
          "INSERT INTO command_receipts (command_id, content_hash, game_revision) VALUES ($1, $2, $3)",
          [receipt.command_id, receipt.content_hash, receipt.game_revision],
        );
      }
    } finally {
      await pool.end();
    }
  });

  const appliedMigrations = async (): Promise<number> => {
    const [row] = await database.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM "${database.schema()}"."__drizzle_migrations"`,
    );
    return row?.count ?? 0;
  };

  const storedReceipts = () =>
    database.query<{ command_id: string; content_hash: string; game_revision: number }>(
      `SELECT command_id, content_hash, game_revision
         FROM "${database.schema()}"."command_receipts"
        ORDER BY game_revision`,
    );

  /** The game written before the migration; games prepared afterwards are checked separately. */
  const storedGames = () =>
    database.query<{ game_id: string; revision: number }>(
      `SELECT game_id, revision FROM "${database.schema()}"."games" WHERE game_id = $1`,
      [gameId],
    );

  const expectPreservedData = async (store: PlayStore): Promise<void> => {
    expect(await store.currentLog(gameId)).toStrictEqual(referenceGameAfterCorrection);
    expect(await store.history(gameId)).toStrictEqual(referenceGameRevisions);
    expect(await storedReceipts()).toStrictEqual(receipts);
    expect(await storedGames()).toStrictEqual([{ game_id: gameId, revision: 7 }]);
  };

  it("applies a new migration after the existing one", async () => {
    const journal = await readJournal(migrationsFolder);
    expect(await appliedMigrations()).toBe(1);

    await database.open().store.migrate();

    expect(journal.entries.length).toBeGreaterThan(1);
    expect(await appliedMigrations()).toBe(journal.entries.length);
  });

  it("keeps the play log, retained revisions, and receipts", async () => {
    const { store } = database.open();

    await store.migrate();

    await expectPreservedData(store);
  });

  it("keeps the data when migrations run again", async () => {
    const { store } = database.open();
    await store.migrate();
    const applied = await appliedMigrations();

    await store.migrate();
    await database.open().store.migrate();

    expect(await appliedMigrations()).toBe(applied);
    await expectPreservedData(store);
  });

  it("lets a migrated database store prepared games next to the existing ones", async () => {
    const { store } = database.open();
    await store.migrate();

    await store.prepareGame({
      ...preparedGame,
      setup: { ...referenceGameSetup, gameId: "new-game" },
    });

    expect((await store.loadGamePackage("new-game"))?.setup.gameId).toBe("new-game");
    await expectPreservedData(store);
  });
});
