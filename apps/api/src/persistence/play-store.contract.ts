import { parsePlayRevision } from "@stats/contracts";
import type { PlayRevision } from "@stats/domain";
import {
  referenceGameAfterCorrection,
  referenceGameBeforeCorrection,
  referenceGameRevisions,
  referenceGameSetup,
} from "@stats/test-fixtures";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import type {
  AppendPlayCommand,
  AppendPlayResult,
  CorrectPlayCommand,
  CorrectPlayResult,
  OpenedPlayStore,
  PlayStore,
  PlayStoreFactory,
  PlayStoreHooks,
} from "./play-store";
import { describeWithDatabase, useTestDatabase } from "./test-database";

/*
 * Storage shared by every PlayStore implementation, checked directly in PostgreSQL:
 * - games(game_id, revision)
 * - plays: current revision of each play; play_revisions: every retained revision. Both have
 *   relational game_id, play_id, order_key, revision, payload_version, capture_completeness,
 *   review_status, and the observation as JSONB.
 * - command_receipts(command_id, content_hash, result)
 */

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
};

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const gameId = referenceGameSetup.gameId;

const recorded = (playId: string, revision: number): PlayRevision => {
  const found = referenceGameRevisions.find(
    (play) => play.playId === playId && play.revision === revision,
  );
  if (found === undefined) {
    throw new Error(`${playId} revision ${revision} is not in the fixture`);
  }
  return found;
};

const play1 = recorded("ref-play-1", 1);
const play2 = recorded("ref-play-2", 1);
const play6Revision1 = recorded("ref-play-6", 1);
const play6Revision2 = recorded("ref-play-6", 2);

const appendCommand = (play: PlayRevision, expectedGameRevision: number): AppendPlayCommand =>
  deepFreeze({ commandId: `append-${play.playId}`, gameId, expectedGameRevision, play });

const correctionOfPlay6: CorrectPlayCommand = deepFreeze({
  commandId: "correct-ref-play-6",
  gameId,
  expectedPlayRevision: 1,
  play: play6Revision2,
  reason: "Wrong yardage",
});

const appendAll = async (store: PlayStore, plays: readonly PlayRevision[]) => {
  const results: AppendPlayResult[] = [];
  for (const [index, play] of plays.entries()) {
    results.push(await store.appendPlay(appendCommand(play, index)));
  }
  return results;
};

type StoredRow = {
  readonly game_id: string;
  readonly play_id: string;
  readonly order_key: string;
  readonly revision: number;
  readonly payload_version: number;
  readonly capture_completeness: string;
  readonly review_status: string;
  readonly observation: unknown;
};

const fromRow = (row: StoredRow) => ({
  playId: row.play_id,
  gameId: row.game_id,
  orderKey: row.order_key,
  revision: row.revision,
  payloadVersion: row.payload_version,
  captureCompleteness: row.capture_completeness,
  reviewStatus: row.review_status,
  observation: row.observation,
});

const storageTables = ["games", "plays", "play_revisions", "command_receipts"] as const;

/**
 * Behavior every PlayStore must have, run against a real PostgreSQL schema per test.
 * See docs/technical/synchronization.md, "Server transaction and idempotency".
 */
export const describePlayStoreContract = (name: string, createStore: PlayStoreFactory): void => {
  describeWithDatabase(`${name} play store`, (databaseUrl) => {
    const admin = useTestDatabase(databaseUrl);
    let testCount = 0;
    let schema = "";
    let opened: OpenedPlayStore[] = [];
    let store: PlayStore;

    const open = (hooks?: PlayStoreHooks): PlayStore => {
      const created = createStore({ url: databaseUrl, schema }, hooks);
      opened.push(created);
      return created.store;
    };

    const query = async <Row extends object>(sql: string): Promise<readonly Row[]> =>
      (await admin.pool().query<Row>(sql)).rows;

    const storedRows = (table: "plays" | "play_revisions") =>
      query<StoredRow>(
        `SELECT game_id, play_id, order_key, revision, payload_version, capture_completeness,
                review_status, observation
           FROM "${schema}"."${table}"
          ORDER BY order_key, revision`,
      );

    const rowCounts = async () => {
      const counts = await Promise.all(
        storageTables.map(async (table) => {
          const [row] = await query<{ count: number }>(
            `SELECT count(*)::int AS count FROM "${schema}"."${table}"`,
          );
          return [table, row?.count] as const;
        }),
      );
      return Object.fromEntries(counts);
    };

    beforeEach(async () => {
      testCount += 1;
      schema = `${admin.schema}_${testCount}`;
      await admin.pool().query(`CREATE SCHEMA "${schema}"`);
      store = open();
      await store.migrate();
      await store.createGame(gameId);
    });

    afterEach(async () => {
      await Promise.all(opened.map((created) => created.close()));
      opened = [];
      await admin.pool().query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    });

    it("types every command result", () => {
      expectTypeOf<AppendPlayResult>().toEqualTypeOf<
        | { readonly kind: "accepted"; readonly gameRevision: number }
        | {
            readonly kind: "duplicate";
            readonly recorded: { readonly kind: "accepted"; readonly gameRevision: number };
          }
        | { readonly kind: "rejected_reused_id" }
        | { readonly kind: "conflict"; readonly current: { readonly gameRevision: number } }
      >();
      expectTypeOf<
        Extract<CorrectPlayResult, { kind: "conflict" }>["current"]
      >().toEqualTypeOf<PlayRevision>();
    });

    describe("migrations", () => {
      it("run again without error", async () => {
        await expect(store.migrate()).resolves.toBeUndefined();
        await expect(open().migrate()).resolves.toBeUndefined();
      });

      it("store structural fields in relational columns and the observation as JSONB", async () => {
        const columns = await query<{ table_name: string; column_name: string; data_type: string }>(
          `SELECT table_name, column_name, data_type
             FROM information_schema.columns
            WHERE table_schema = '${schema}' AND table_name IN ('plays', 'play_revisions')`,
        );
        for (const table of ["plays", "play_revisions"]) {
          const types = Object.fromEntries(
            columns
              .filter((column) => column.table_name === table)
              .map((column) => [column.column_name, column.data_type]),
          );
          expect(types).toMatchObject({
            game_id: "text",
            play_id: "text",
            order_key: "text",
            revision: "integer",
            payload_version: "integer",
            observation: "jsonb",
          });
        }
      });
    });

    describe("appending", () => {
      it("accepts the six reference plays, one game revision each", async () => {
        const results = await appendAll(store, referenceGameBeforeCorrection);

        expect(results).toStrictEqual(
          [1, 2, 3, 4, 5, 6].map((gameRevision) => ({ kind: "accepted", gameRevision })),
        );
        expect(await store.currentLog(gameId)).toStrictEqual(referenceGameBeforeCorrection);
        expect(await store.history(gameId)).toStrictEqual(referenceGameBeforeCorrection);
      });

      it("stores observations that parse back to equal play revisions", async () => {
        await appendAll(store, referenceGameBeforeCorrection);

        const parsed = (await storedRows("plays")).map((row) => parsePlayRevision(fromRow(row)));

        expect(parsed).toStrictEqual(
          referenceGameBeforeCorrection.map((play) => ({ ok: true, value: play })),
        );
      });

      it("leaves the frozen commands unchanged and returns JSON-safe results", async () => {
        const command = appendCommand(play1, 0);
        const commandCopy = copyOf(command);

        const result = await store.appendPlay(command);

        expect(command).toStrictEqual(commandCopy);
        expect(JSON.parse(JSON.stringify(result))).toStrictEqual(result);
      });
    });

    describe("correcting", () => {
      it("replaces the current revision and keeps the previous one as history", async () => {
        await appendAll(store, referenceGameBeforeCorrection);

        expect(await store.correctPlay(correctionOfPlay6)).toStrictEqual({
          kind: "accepted",
          gameRevision: 7,
        });
        expect(await store.currentLog(gameId)).toStrictEqual(referenceGameAfterCorrection);
        expect(await store.history(gameId)).toStrictEqual(referenceGameRevisions);
      });
    });

    describe("command receipts", () => {
      it("return the recorded result for the same command ID and content, writing nothing", async () => {
        const command = appendCommand(play1, 0);
        await store.appendPlay(command);
        const countsAfterFirst = await rowCounts();

        expect(await store.appendPlay(command)).toStrictEqual({
          kind: "duplicate",
          recorded: { kind: "accepted", gameRevision: 1 },
        });
        expect(await rowCounts()).toStrictEqual(countsAfterFirst);
        expect(countsAfterFirst).toStrictEqual({
          games: 1,
          plays: 1,
          play_revisions: 1,
          command_receipts: 1,
        });
      });

      it("treat the same content with keys in another order as a duplicate", async () => {
        const command = appendCommand(play1, 0);
        await store.appendPlay(command);
        const reordered: AppendPlayCommand = {
          play: command.play,
          expectedGameRevision: command.expectedGameRevision,
          gameId: command.gameId,
          commandId: command.commandId,
        };

        expect((await store.appendPlay(reordered)).kind).toBe("duplicate");
      });

      it("return the recorded result of a retried correction", async () => {
        await appendAll(store, referenceGameBeforeCorrection);
        await store.correctPlay(correctionOfPlay6);

        expect(await store.correctPlay(correctionOfPlay6)).toStrictEqual({
          kind: "duplicate",
          recorded: { kind: "accepted", gameRevision: 7 },
        });
        expect(await store.history(gameId)).toStrictEqual(referenceGameRevisions);
      });

      it("reject the same command ID with different content, writing nothing", async () => {
        await store.appendPlay(appendCommand(play1, 0));
        const countsBefore = await rowCounts();

        expect(
          await store.appendPlay({ ...appendCommand(play2, 1), commandId: "append-ref-play-1" }),
        ).toStrictEqual({ kind: "rejected_reused_id" });
        expect(await rowCounts()).toStrictEqual(countsBefore);
        expect(await store.currentLog(gameId)).toStrictEqual([play1]);
      });

      it("reject an append's command ID reused for a correction", async () => {
        await appendAll(store, referenceGameBeforeCorrection);

        expect(
          await store.correctPlay({ ...correctionOfPlay6, commandId: "append-ref-play-6" }),
        ).toStrictEqual({ kind: "rejected_reused_id" });
        expect(await store.currentLog(gameId)).toStrictEqual(referenceGameBeforeCorrection);
      });
    });

    describe("change history", () => {
      it("records the game revision of every retained play revision", async () => {
        await appendAll(store, referenceGameBeforeCorrection);
        await store.correctPlay(correctionOfPlay6);

        const rows = await query<{ play_id: string; revision: number; game_revision: number }>(
          `SELECT play_id, revision, game_revision
             FROM "${schema}"."play_revisions"
            ORDER BY game_revision`,
        );

        expect(rows).toStrictEqual([
          ...referenceGameBeforeCorrection.map((play, index) => ({
            play_id: play.playId,
            revision: play.revision,
            game_revision: index + 1,
          })),
          { play_id: play6Revision2.playId, revision: 2, game_revision: 7 },
        ]);
      });

      it("starts a game's supported changes at the revision it was created or prepared at", async () => {
        await store.prepareGame({
          setup: { ...referenceGameSetup, gameId: "later-game" },
          gameRevision: 5,
        });

        const rows = await query<{ game_id: string; changes_from_revision: number }>(
          `SELECT game_id, changes_from_revision FROM "${schema}"."games" ORDER BY game_id`,
        );

        expect(rows).toStrictEqual([
          { game_id: "later-game", changes_from_revision: 5 },
          { game_id: gameId, changes_from_revision: 0 },
        ]);
      });
    });

    describe("snapshot", () => {
      const preparedAtRevisionZero = { setup: referenceGameSetup, gameRevision: 0 };

      it("reads the package and the current plays of the game", async () => {
        await store.prepareGame(preparedAtRevisionZero);
        await appendAll(store, referenceGameBeforeCorrection);
        await store.correctPlay(correctionOfPlay6);

        const snapshot = await store.snapshot(gameId);

        expect(snapshot?.gamePackage.gameRevision).toBe(7);
        expect(snapshot?.gamePackage.setup.gameId).toBe(gameId);
        expect(snapshot?.plays).toStrictEqual(referenceGameAfterCorrection);
      });

      it("finds nothing for a game without a package", async () => {
        expect(await store.snapshot(gameId)).toBeUndefined();
        expect(await store.snapshot("unknown-game")).toBeUndefined();
      });

      it("never mixes a game revision with the plays of another one while plays are appended", async () => {
        // A valid package has a revision of at least 1, so the game gets its first play before
        // its package; a game read at revision 0 would not be a valid package.
        const [first, ...rest] = referenceGameBeforeCorrection as [PlayRevision, ...PlayRevision[]];
        await store.appendPlay(appendCommand(first, 0));
        await store.prepareGame({ setup: referenceGameSetup, gameRevision: 1 });
        const reader = open();
        const appendRest = async () => {
          for (const [index, play] of rest.entries()) {
            await store.appendPlay(appendCommand(play, index + 1));
          }
        };

        const [, ...snapshots] = await Promise.all([
          appendRest(),
          ...Array.from({ length: 30 }, () => reader.snapshot(gameId)),
        ]);
        expect(await store.currentLog(gameId)).toHaveLength(referenceGameBeforeCorrection.length);

        for (const snapshot of snapshots) {
          expect(snapshot?.plays).toHaveLength(snapshot?.gamePackage.gameRevision ?? -1);
        }
      });
    });

    describe("optimistic concurrency", () => {
      it("reports a stale expected game revision as a conflict, writing nothing", async () => {
        await store.appendPlay(appendCommand(play1, 0));
        const countsBefore = await rowCounts();

        expect(await store.appendPlay(appendCommand(play2, 0))).toStrictEqual({
          kind: "conflict",
          current: { gameRevision: 1 },
        });
        expect(await rowCounts()).toStrictEqual(countsBefore);
      });

      it("reports a stale expected play revision as a conflict with the current play", async () => {
        await appendAll(store, referenceGameBeforeCorrection);
        const countsBefore = await rowCounts();

        expect(
          await store.correctPlay({ ...correctionOfPlay6, expectedPlayRevision: 2 }),
        ).toStrictEqual({ kind: "conflict", current: play6Revision1 });
        expect(await rowCounts()).toStrictEqual(countsBefore);
        expect(await store.currentLog(gameId)).toStrictEqual(referenceGameBeforeCorrection);
      });

      it("accepts exactly one of two concurrent appends on two connections", async () => {
        const other = open();

        const results = await Promise.all([
          store.appendPlay(appendCommand(play1, 0)),
          other.appendPlay(appendCommand(play2, 0)),
        ]);

        expect(results.map(({ kind }) => kind).sort()).toStrictEqual(["accepted", "conflict"]);
        expect(results).toContainEqual({ kind: "accepted", gameRevision: 1 });
        expect(results).toContainEqual({ kind: "conflict", current: { gameRevision: 1 } });
        expect(await store.currentLog(gameId)).toHaveLength(1);
        expect((await rowCounts()).command_receipts).toBe(1);
      });
    });

    describe("transactions", () => {
      const injectedFailure = "injected failure before the receipt";
      const failing: PlayStoreHooks = {
        beforeReceiptWrite: () => {
          throw new Error(injectedFailure);
        },
      };

      it("persist nothing from an append that fails before its receipt", async () => {
        const command = appendCommand(play1, 0);

        await expect(open(failing).appendPlay(command)).rejects.toThrow(injectedFailure);
        expect(await rowCounts()).toStrictEqual({
          games: 1,
          plays: 0,
          play_revisions: 0,
          command_receipts: 0,
        });
        expect(await store.appendPlay(command)).toStrictEqual({
          kind: "accepted",
          gameRevision: 1,
        });
      });

      it("persist nothing from a correction that fails before its receipt", async () => {
        await appendAll(store, referenceGameBeforeCorrection);
        const countsBefore = await rowCounts();

        await expect(open(failing).correctPlay(correctionOfPlay6)).rejects.toThrow(injectedFailure);
        expect(await rowCounts()).toStrictEqual(countsBefore);
        expect(await store.currentLog(gameId)).toStrictEqual(referenceGameBeforeCorrection);
      });
    });
  });
};
