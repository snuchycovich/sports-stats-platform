import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, it } from "vitest";

const LOCAL_SETUP =
  "start PostgreSQL with `docker compose up -d --wait` and run with " +
  "DATABASE_URL=postgres://stats:stats@localhost:5432/stats_test";

const resolveDatabaseUrl = (): string | undefined => {
  const url = process.env["DATABASE_URL"];
  if (url === undefined || url === "") {
    if (process.env["CI"]) {
      throw new Error(
        "DATABASE_URL must be set in CI: database integration tests cannot be skipped.",
      );
    }
    return undefined;
  }
  return url;
};

/**
 * Declares a test suite that needs PostgreSQL. Without DATABASE_URL the suite is skipped
 * locally, with the setup instructions in its title, and fails in CI.
 */
export const describeWithDatabase = (title: string, body: (databaseUrl: string) => void): void => {
  const databaseUrl = resolveDatabaseUrl();
  if (databaseUrl === undefined) {
    const reason = `DATABASE_URL is not set: ${LOCAL_SETUP}`;
    process.stderr.write(`Skipping "${title}": ${reason}\n`);
    describe.skip(title, () => {
      it(reason, () => {});
    });
    return;
  }
  describe(title, () => body(databaseUrl));
};

export type TestDatabase = {
  /** Schema created for this test file; it is the connection's search path. */
  readonly schema: string;
  /** Pool connected to the isolated schema, available once `beforeAll` has run. */
  readonly pool: () => Pool;
};

/**
 * Creates an isolated schema before the suite's tests and drops it, with everything in it,
 * afterwards. Call it inside `describeWithDatabase`.
 */
export const useTestDatabase = (databaseUrl: string): TestDatabase => {
  const schema = `test_${randomUUID().replaceAll("-", "")}`;
  let pool: Pool | undefined;

  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}` });
    await pool.query(`CREATE SCHEMA "${schema}"`);
  });

  afterAll(async () => {
    if (pool === undefined) {
      return;
    }
    await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await pool.end();
  });

  return {
    schema,
    pool: () => {
      if (pool === undefined) {
        throw new Error("The test database is only available inside tests and hooks.");
      }
      return pool;
    },
  };
};
