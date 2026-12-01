import { expect, it } from "vitest";
import { describeWithDatabase, useTestDatabase } from "./test-database";

describeWithDatabase("PostgreSQL test database", (databaseUrl) => {
  const database = useTestDatabase(databaseUrl);

  it("runs SELECT 1", async () => {
    const result = await database.pool().query<{ one: number }>("SELECT 1 AS one");

    expect(result.rows).toStrictEqual([{ one: 1 }]);
  });

  it("works in the schema created for this test file", async () => {
    const result = await database
      .pool()
      .query<{ schema: string }>("SELECT current_schema() AS schema");

    expect(result.rows).toStrictEqual([{ schema: database.schema }]);
  });
});
