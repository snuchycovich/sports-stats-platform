# ADR-004 — PostgreSQL Access with Drizzle ORM

- **Date:** 30 November 2026
- **Status:** Accepted for the prototype
- **Scope:** Server persistence in `apps/api`: schema, migrations, transactions, command receipts, and the JSONB play payload
- **Related:** [ADR-001](ADR-001-choix-techniques-plateforme-statistiques.md), [ADR-003](ADR-003-runtime-schema-library.md), [Architecture](../technical/architecture.md), [Synchronization](../technical/synchronization.md), [Spike notes](../archive/spike-postgres-access.md)

## Context

ADR-001 accepted PostgreSQL with relational structure and a versioned JSONB play payload, and idempotent commands with optimistic concurrency. It left the ORM open. Blocking decision 4 in [getting started](../getting-started.md) requires a small spike that proves transactions, migrations, JSONB mapping, and optimistic updates before one is chosen.

The server must:

- store the accepted change, the retained revision, and a durable command receipt in **one transaction**;
- reject a stale expected game or play revision as a **conflict** that writes nothing, even when two commands race on two connections;
- return the recorded result for a repeated command ID with identical content, and reject the same ID with different content;
- keep structural fields (`game_id`, `play_id`, `order_key`, `revision`, `payload_version`) in **relational columns** and the observation in **JSONB**, validated with `@stats/contracts` at the boundary, because TypeScript types do not exist at runtime;
- apply **generated, reviewable migrations**, and repeat them without error.

Drizzle ORM 0.45.4 and Prisma 7.10.1 were each implemented behind the same `PlayStore` interface, both with node-postgres. Both ran the same 17-test contract suite (`apps/api/src/persistence/play-store.contract.ts`) against PostgreSQL 18, with one schema per test. TypeORM 1.1 was compared from documentation and source code only. The measurements come from the [spike notes](../archive/spike-postgres-access.md) and were taken locally on 30 November 2026.

| Capability | Drizzle 0.45.4 | Prisma 7.10.1 |
| --- | --- | --- |
| Contract suite (migrations, JSONB round trip, correction with retained history, receipts, conflicts, concurrent appends, rollback) | 17/17, stable over 5 runs | 17/17, stable over 5 runs |
| Raw SQL needed | None | None |
| Conditional revision update | `update … where revision = expected` plus `.returning()`; the correction locks the game row with `.for("update")` | `updateMany` plus `count`; the correction uses an atomic `increment` |
| Transactions | `db.transaction(async tx => …)`; a thrown error rolls back and reaches the caller unchanged; no default timeout | `$transaction(async tx => …)`; same rollback; default `timeout` 5,000 ms and `maxWait` 2,000 ms |
| JSONB on write | `jsonb()` column typed `unknown`; any value compiles | `InputJsonValue`; `PlayObservation` is accepted structurally, so a non-JSON field would fail to compile |
| JSONB on read | `unknown`, validated with `parsePlayRevision` | `JsonValue`, validated with `parsePlayRevision` |
| Creating a migration | `drizzle-kit generate`, diffed against a committed snapshot; no database needed | `prisma migrate dev --create-only`; needs a live database and a shadow database |
| Applying migrations | In process: `migrate(db, { migrationsFolder, migrationsSchema })`, 18 ms | CLI only (`prisma migrate deploy` in a child process), 340 ms |
| Foreign keys in a non-`public` schema | Generated as `REFERENCES "public"."games"`, so they were dropped for the per-test schemas | Unqualified; kept |
| Generated code | Migration SQL and a snapshot | A client of about 7,400 lines, generated on install and git-ignored |
| Native binaries | None | Schema engine (24 MB), downloaded on first Migrate use |
| TypeScript 7.0.2, project settings (`skipLibCheck: true`) | No errors | No errors, generated client included |
| TypeScript 7.0.2, `skipLibCheck: false` | 67 errors in Drizzle's type files, mostly unused dialects; the same with TypeScript 5.9.3, so not caused by TypeScript 7 | No errors |
| Contract suite time | About 0.65 s | About 7.1 s, almost all CLI migrations |
| Startup in plain Node | Import about 150 ms; first query about 1 ms | Import about 17 ms; first query about 55 ms (WebAssembly query compiler) |
| Bundle size added to shared code (esbuild, minified / gzip) | About 88 kB / 23 kB | About 4.9 MB / 1.7 MB |
| Installed runtime packages | `drizzle-orm` 16 MB (most of it dialects that are not loaded) | `@prisma/client` 71 MB |
| Store size, non-blank non-comment lines | 169 store plus 26 schema | 159 store plus 46 schema |

Both libraries have a major version in progress: Drizzle 1.0 is at `1.0.0-rc.6`, and the npm `latest` tag of the Prisma CLI already points to `8.0.0-rc.36`.

## Decision

1. **Use Drizzle ORM with node-postgres.** `drizzle-orm` 0.45.4, `drizzle-kit` 0.31.11, and `pg` 8. Drizzle versions are pinned exactly. The upgrade to 1.0 is a separate, planned change: `drizzle-kit up` converts the migrations folder.
2. **The schema is TypeScript; migrations are generated SQL.** Tables are declared in `apps/api/src/persistence/drizzle-schema.ts`. `pnpm --filter @stats/api db:generate` writes `apps/api/drizzle/`, which is reviewed and committed. Generated SQL is not edited by hand. A change that needs custom SQL gets its own custom migration.
3. **Migrations are applied in process** with Drizzle's migrator, which records applied migrations in the target schema. Tests create, migrate, and drop a schema per test.
4. **The JSONB payload is validated, not trusted.** The `observation` column is declared without `$type<T>()`, which would only be a compile-time annotation. Every stored row goes through `parsePlayRevision` from `@stats/contracts` when read, in line with ADR-003.
5. **Revision checks are conditional updates expressed in the query builder.** An append sets the game revision to `expected + 1` where it still equals `expected`; no returned row is a conflict. A correction updates the play where its revision equals the expected one, then increments the game revision under a row lock. These need no raw SQL. Raw SQL remains available for cases the builder cannot express.
6. **One transaction per command** stores the change, the retained revision, and the receipt. Duplicates are detected before conflicts, so a retry after a committed command returns its recorded result. The receipt stores a SHA-256 fingerprint of the command's kind and content with sorted keys.
7. **`PlayStore` is the persistence boundary.** The contract suite stays and runs against the selected implementation. Any future implementation must pass the same suite.

## Consequences

- No code generation, native binary, or network download is needed to build, type-check, or migrate. CI needs only the PostgreSQL service.
- Migrations run in milliseconds in process, which keeps one schema per test practical. The database contract suite runs in under a second.
- Drizzle does not check JSON on write. A small type-level test that `PlayObservation` stays JSON-compatible would recover the check Prisma gives. Add it when the payload grows.
- drizzle-kit qualifies foreign keys with `"public"`, so the spike's tables have no `game_id` foreign keys. Before tables leave the spike, decide how to restore integrity: give each test file its own database instead of its own schema, or keep production tables in `public` and test with databases.
- `skipLibCheck: true` must stay while Drizzle 0.45 is used, because Drizzle's type files report errors when checked under the project's strict settings, `exactOptionalPropertyTypes` included.
- Importing Drizzle costs about 150 ms once at startup. This is negligible for a long-running API process.
- The Drizzle website documents 1.0, not 0.45: folder-per-migration layout, migration options, and relational queries differ. Use the 0.45 type definitions as the reference until the upgrade.
- Drizzle wraps driver errors in `DrizzleQueryError`. Code that needs a PostgreSQL error code, such as `23505` for a unique violation, reads it from `cause`.
- The Prisma implementation, its schema, migrations, generated client, and dependencies are removed. The spike notes keep its measurements.

## Rejected alternatives

- **Prisma 7:** It passed every proof, and it offers useful structural JSON typing on write, unqualified foreign keys, and clean type files. It was rejected for these reasons:
  - Migrations can only be applied through a CLI process, which is ten times slower per schema and makes per-test isolation slow.
  - Creating a migration needs a live database.
  - It adds a generated client and a schema-engine binary downloaded at first use, which means extra build steps and a network dependency in CI.
  - It adds about 4.9 MB to the server bundle.
  - Prisma 8 is already the default on npm, so a rewrite would likely follow soon.
- **TypeORM 1.1:** Not prototyped. Its `@VersionColumn` does not add a revision condition to `save()`; conflicts are only detected on optimistic-lock reads, confirmed in its source code. Conditional updates would therefore need the query builder anyway. Its decorator-based entity classes conflict with the project's plain-data style, migrations are generated as TypeScript classes that wrap SQL, and raw query results are untyped.
- **node-postgres without an ORM:** It meets every requirement, but every query would be written as SQL strings with hand-typed results. Generated migrations would be lost, along with type-checked column names in the query builder.
