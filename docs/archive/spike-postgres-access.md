# Spike: PostgreSQL access (ISSUE-015)

**Outcome:** Drizzle was selected in [ADR-004](../adr/ADR-004-postgresql-access.md). The Prisma implementation described below was removed after the spike; this file keeps its measurements.

Working notes for the PostgreSQL access spike. Each candidate implements the same `PlayStore` and runs the same contract suite (`apps/api/src/persistence/play-store.contract.ts`) against PostgreSQL 18. The decision itself belongs in a new ADR.

## Drizzle ORM

**Setup:** `drizzle-orm` 0.45.4 and `drizzle-kit` 0.31.11, both pinned exactly, with node-postgres (`pg` 8.23). Version 1.0 is still a release candidate.

**Result:** all 17 contract tests pass, stable over 5 consecutive runs, in about 0.65 s for the suite against a local container.

### Lines of code

| File | Lines | Non-blank, non-comment |
| --- | --- | --- |
| `src/persistence/drizzle-play-store.ts` (store) | 181 | 169 |
| `src/persistence/drizzle-schema.ts` (tables) | 36 | 26 |
| `drizzle.config.ts` | 7 | 6 |
| `drizzle/0000_init.sql` (generated) | 34 | — |
| `drizzle/meta/*.json` (generated) | 5.4 kB | — |

The shared files are not counted: the `PlayStore` types, the contract suite, the test-database helper, and `stored-play.ts` (71 lines: receipt fingerprint, receipt check, and the checked row reader, used by both stores).

### Raw SQL

None. Drizzle expresses both revision checks:

- **Append:** `UPDATE games SET revision = expected + 1 WHERE game_id = ? AND revision = expected`. The new value is computed from the expected revision, so there is no `sql` template and no `revision + 1` expression. An empty `.returning()` means a conflict. Under READ COMMITTED, a concurrent append blocks on the row lock, then re-checks the condition and matches nothing.
- **Correction:** a conditional `UPDATE plays … WHERE revision = expectedPlayRevision`. The game revision is then incremented after `SELECT … FOR UPDATE`, through the query builder's `.for("update")`.

### JSONB mapping

- The `observation` column is declared `jsonb()` **without** `$type<T>()`, so Drizzle types it as `unknown`.
- Every row read back goes through `parsePlayRevision` from `@stats/contracts`, which returns a typed `PlayRevision` or throws on corrupt data. No type assertions.
- `$type<T>()` would only have been a compile-time annotation, with no runtime check.

### Migration workflow

1. Edit `apps/api/src/persistence/drizzle-schema.ts`.
2. Run `pnpm --filter @stats/api db:generate` (`drizzle-kit generate`). It compares the schema with the last snapshot and writes `drizzle/NNNN_<name>.sql` plus `drizzle/meta/` (snapshot and journal). No database connection is needed.
3. Review the SQL and commit the whole `apps/api/drizzle/` folder.
4. Apply in process: `migrate(db, { migrationsFolder, migrationsSchema })` from `drizzle-orm/node-postgres/migrator`. Applied migrations are recorded in `__drizzle_migrations`, so running it again changes nothing.

### Findings

- **Foreign keys are qualified with `"public"`.** drizzle-kit 0.31 writes `REFERENCES "public"."games"`, which breaks the per-test schemas. The spike drops the `game_id` foreign keys instead of editing generated SQL. Before production, decide whether to keep `public`-only schemas or restore integrity another way.
- **Migration tracking defaults to a shared `drizzle` schema.** Several schemas in one database would then share one history, so the store passes `migrationsSchema` set to its own schema.
- **The generated `meta/*.json` files don't follow oxfmt formatting.** `apps/api/drizzle/**` is in the oxfmt ignore list, since drizzle-kit rewrites these files.
- **Transaction type:** 0.45 does not offer a convenient exported transaction type for this use, so it is derived with `Parameters<Parameters<Database["transaction"]>[0]>[0]`.
- **Errors:** an error thrown inside `db.transaction` rolls everything back and reaches the caller unchanged. That is how the injected failure before the receipt is proved.

### TypeScript 7

- **No problems with the project's settings.** The store, schema, and tests type-check with TypeScript 7.0.2 under `strict` and `exactOptionalPropertyTypes`.
- **Drizzle's own type files have errors when checked.** With `skipLibCheck: false` (the repository uses `true`), they report 72 errors:
  - Most are in dialects this project does not use: Gel, MySQL, SingleStore, SQLite.
  - Some are missing optional peer modules, such as `gel`.
  - Some are declarations that conflict with `exactOptionalPropertyTypes`.
  - Three are in `pg-core` (`PgPolicy`, `PgRole`, `PgRelationalQuery`).
- **These errors are not specific to TypeScript 7.** TypeScript 5.9.3 reports the same 72 errors with the same codes.
- **Keep `skipLibCheck: true`** while Drizzle 0.45 is in use.
- **drizzle-kit is unaffected.** It loads `drizzle.config.ts` with its own loader, independently of the workspace TypeScript version.

## Prisma

**Setup:** `prisma`, `@prisma/client`, and `@prisma/adapter-pg`, all pinned to 7.10.1. The client is the generated `prisma-client` client, using the node-postgres driver adapter over a `pg` pool. Migrations are created and applied with Prisma Migrate.

**Result:** all 17 contract tests pass, stable over 5 consecutive runs, in about **7.1 s** for the suite. Drizzle takes about 0.65 s, and almost all of the difference is the `prisma migrate deploy` process started before each test.

### Lines of code

| File | Lines | Non-blank, non-comment |
| --- | --- | --- |
| `src/persistence/prisma-play-store.ts` (store) | 174 | 159 |
| `prisma/schema.prisma` (models) | 59 | 46 |
| `prisma.config.ts` | 9 | 7 |
| `prisma/migrations/…_init/migration.sql` (generated) | 50 | — |
| `generated/prisma/` (generated client, not committed) | about 7,400 lines of TypeScript, 300 kB | — |

### Raw SQL

None:

- **Append:** `game.updateMany({ where: { gameId, revision: expected }, data: { revision: expected + 1 } })`. A `count` of 0 means a conflict.
- **Correction:** a conditional `play.updateMany` on the expected play revision, followed by the atomic `game.update({ data: { revision: { increment: 1 } } })`. Unlike the Drizzle store, no row lock query is needed.

### JSONB typed against `PlayObservation` without casts

- **Prisma's own types:** a `Json` column is typed `JsonValue` on read and `InputJsonValue` on write. Typing it as a specific shape needs a third-party generator such as `prisma-json-types-generator`. The spike does not use one.
- **Write:** the store builds `Prisma.PlayUncheckedCreateInput` with `observation: play.observation`. `PlayObservation` is a readonly type alias of plain JSON data (strings, numbers, literals, nested objects, and a tuple), so TypeScript accepts it as an `InputJsonValue` structurally, with no cast or conversion. If a non-JSON value such as a `Date`, `Map`, or `undefined` were ever added to the domain type, this assignment would stop compiling. That makes it a compile-time check that the payload remains JSON.
- **Read:** the column comes back as `JsonValue` and goes through the shared `parseStoredPlay`, which runs `parsePlayRevision`. It returns a typed `PlayObservation` or throws on corrupt data.
- **Compared with Drizzle:** the read side is the same in both stores. On the write side, Prisma's input type gives a useful structural check, while Drizzle's untyped `jsonb()` column accepts anything.

### Migration workflow

1. Edit `apps/api/prisma/schema.prisma`.
2. Run `DATABASE_URL=… pnpm --filter @stats/api prisma:migrate --name <name>` (`prisma migrate dev --create-only`). It **needs a live database**, plus permission to create a temporary shadow database, and writes `prisma/migrations/<timestamp>_<name>/migration.sql`. `migration_lock.toml` is written once.
3. Review the SQL and commit `apps/api/prisma/migrations/`.
4. The client is regenerated by `prisma generate`, which runs from the `apps/api` `postinstall` script. `apps/api/generated/` is git-ignored.
5. Apply with `prisma migrate deploy`. **Prisma has no programmatic migrate API**, so `migrate()` starts the CLI in a child process, with `DATABASE_URL` carrying `?schema=<schema>`. Applied migrations are recorded in `_prisma_migrations` in that schema, so running it again changes nothing.

### Findings

- **Foreign keys are unqualified** (`REFERENCES "games"`), so the per-test schemas work and the Prisma schema keeps its `game_id` foreign keys. The Drizzle schema had to drop them.
- **Creating a migration needs a database.** drizzle-kit only diffs against a committed snapshot.
- **Migrations can only be applied through the CLI.** Each `migrate()` starts a Node process, which takes about 0.4 s per test schema. For production, run `prisma migrate deploy` as a release step instead.
- **Prisma 8 is coming.** The npm `latest` tag of the `prisma` CLI already points to `8.0.0-rc.36`, so an unpinned `pnpm add prisma` installs the release candidate. The 7.10.1 CLI also prints an "Update available 7.10.1 -> 8.0.0-rc.36" notice. The store hides it with `PRISMA_HIDE_UPDATE_MESSAGE`.
- **Install scripts:** pnpm 12 asks whether `prisma` and `@prisma/engines` may run their install scripts. Both are set to `false` in `pnpm-workspace.yaml`, and generation still works. The schema-engine binary for Migrate is downloaded **on first CLI use** instead, so CI needs network access to Prisma's binary host.
- **The generated client is part of the build:** CI and fresh clones need `prisma generate` before type-checking or testing, which the `postinstall` script provides. The client is imported as source and type-checked under the repository's strict settings, `exactOptionalPropertyTypes` included, without errors.
- **Transactions:** interactive transactions default to `timeout: 5000` ms and `maxWait: 2000` ms. The contract suite stays well within them, including the concurrent appends that wait on a row lock.
- **Small mismatches:**
  - `findUnique` returns `null` where the shared code expects `undefined`.
  - The generated model `PlayRevision` has the same name as the domain type.
  - `$disconnect()` does not close a `pg` pool passed to the adapter, so the store closes both.
  - knip reports a configuration hint about the `.prisma` extension, which is not an error.

### TypeScript 7

- **No problems with the project's settings.** The store and the generated client type-check with TypeScript 7.0.2.
- **No errors in Prisma's own type files**, even with `skipLibCheck: false`. All 67 remaining library errors in that mode are in Drizzle's type files.
- **Drizzle's errors went down from 72 to 67** once `@prisma/client` was installed. That package is an optional peer of `drizzle-orm`, so some "Cannot find module" errors disappeared.
- **The Prisma CLI is unaffected.** It loads `prisma.config.ts` itself, independently of the workspace TypeScript.

## Comparison summary

| | Drizzle 0.45 | Prisma 7.10 |
| --- | --- | --- |
| Contract tests | 17/17 | 17/17 |
| Suite time (local) | about 0.65 s | about 7.1 s (CLI migrate per schema) |
| Store, non-blank non-comment lines | 169 | 159 |
| Schema definition | 26 lines, TypeScript | 46 lines, Prisma schema language |
| Raw SQL | None | None |
| Conditional revision update | `update … where revision = expected` plus `.returning()`; `.for("update")` for the correction | `updateMany` plus `count`; atomic `increment` for the correction |
| JSONB write typing | `unknown` (no check) | `InputJsonValue`, which structurally checks that `PlayObservation` is JSON |
| JSONB read | `unknown`, checked with the contracts | `JsonValue`, checked with the contracts |
| Create a migration | No database needed | Live database plus shadow database |
| Apply a migration in process | Yes (`migrate()`) | No, CLI only |
| Foreign keys across schemas | Qualified with `public`, dropped in the spike | Unqualified, kept |
| Generated code | Migration SQL and snapshot only | Client (about 7,400 lines), generated on install |
| Native binary | None | Schema engine, downloaded on first Migrate use |
| Library type files under `skipLibCheck: false` | 67 errors (same under TypeScript 5.9) | 0 errors |
