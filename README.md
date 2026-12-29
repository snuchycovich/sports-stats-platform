# sports-stats-platform

A statistics platform for tackle American football and flag football. Statisticians record each play once, even without a network, so the paper-to-digital double entry disappears. Corrections are preserved, and trustworthy statistics are rebuilt from the play log. The web application is named **Statika**.

> **Status: early prototype.** The domain engine, contracts, and server foundations are in place; local capture in the web app has started. Nothing is production-ready, and play entry, offline storage, and synchronization are not implemented yet.
>
> - `packages/domain` calculates situations, statistics, corrections, and the uncertainty summary of the prototype rush/pass profile. `packages/contracts` validates play observations, play revisions, and game packages at runtime. `packages/test-fixtures` holds the reference game.
> - `apps/api` is a NestJS application with configuration validation, a `/health` endpoint, a shared error format, and graceful shutdown, bundled with tsdown. PostgreSQL access (Drizzle) is proven by a play store and its contract tests but not exposed by any endpoint yet.
> - `apps/web` (Statika) is a React, Vite, and Tailwind CSS app. Its Live Capture screen shows the reference game's teams, situation, and provisional status, loaded from seed data until the game package endpoint exists.
> - Unit, API integration (PostgreSQL), web component (jsdom), and end-to-end (Playwright, against the production build) tests run in CI, with type checking, Oxlint, Oxfmt, Knip, boundary checks, an API smoke test, and a dependency audit.

## Prerequisites

- Node.js 22.12 or later, 24, or 26 and later (required by Vitest, see `engines` in `package.json`)
- pnpm 12.3.4, pinned in the `packageManager` field of `package.json`
- Docker, to run the PostgreSQL database used by the API integration tests (optional otherwise)

## Getting started

```sh
pnpm install
pnpm exec playwright install chromium
```

The second command downloads the Chromium browser used by the end-to-end tests. Run it again when a Playwright update changes the browser version; the tests then fail with `Executable doesn't exist`.

To run the API tests that need PostgreSQL, start the local database defined in `compose.yaml` (PostgreSQL 18, data kept in memory) and pass its URL:

```sh
docker compose up -d --wait
DATABASE_URL=postgres://stats:stats@localhost:5432/stats_test pnpm test:api
```

Without `DATABASE_URL`, those suites are skipped locally with the setup instructions in their title. In CI they never skip.

To work on an application:

```sh
pnpm --filter @stats/web dev       # Statika on Vite's development server
pnpm --filter @stats/web preview   # serve the production build of the web app
pnpm --filter @stats/api start     # start the built API (PORT defaults to 3000)
```

The API keeps its data in memory and starts with no prepared game. To try the play and game-package routes, start it with a JSON array of game packages; `apps/api/prepared-games.example.json` holds the reference game:

```sh
PREPARED_GAMES_FILE=prepared-games.example.json pnpm --filter @stats/api start
```

The path is relative to `apps/api`. Every package is checked with the shared contract, and the API does not start if the file cannot be read or holds an invalid package. Browse the API reference at `http://localhost:3000/docs`, which reads `http://localhost:3000/openapi.json`.

The web app downloads a game's package from the API the first time the game is opened, then reopens it from the device, offline included. It calls the API under the same-origin `/api` prefix; the Vite development and preview servers forward `/api` to `http://localhost:3000`, so start the API as above before opening `/games/ref-game/capture`. A deployment serves the API under `/api`, or sets `VITE_API_BASE_URL` to its URL when building the web app.

## Commands

Run these from the repository root.

```sh
pnpm build
pnpm test
pnpm test:unit
pnpm test:api
pnpm test:web
pnpm test:e2e
pnpm smoke:api
pnpm lint
pnpm format:check
pnpm format
pnpm knip
pnpm audit:deps
pnpm typecheck
pnpm check:boundaries
pnpm check:quality
```

- `pnpm build` runs the `build` script of every workspace that defines one. `apps/web` is built with Vite into `apps/web/dist`, and `apps/api` is bundled with tsdown into `apps/api/dist/main.js`. Each app bundles the workspace packages it uses, together with their own dependencies; only the app's declared dependencies stay external. `packages/*` are never built on their own.
- `pnpm test` runs the three Vitest projects defined in `vitest.config.ts`; `pnpm test:unit`, `pnpm test:api`, and `pnpm test:web` run one each:
  - `unit`: `packages/*/src/**/*.test.ts` and `apps/api/src/**/*.test.ts`. It also type-checks the package tests with `tsconfig.unit.json`, so `expectTypeOf` and `// @ts-expect-error` assertions fail the run.
  - `api`: `apps/api/src/**/*.int.test.ts`, API integration tests over real sockets, and the PostgreSQL suites described above.
  - `web`: `apps/web/src/**/*.test.{ts,tsx}`, web logic and React component tests with React Testing Library in jsdom. CSS imports resolve to empty modules there.
- `pnpm test:e2e` runs the Playwright tests in `apps/web/e2e` in Chromium. Start PostgreSQL with `docker compose up -d --wait` first. Playwright builds the web app and API, runs Vite preview on port 4173, and starts a separate API on port 4174 with a fresh PostgreSQL schema. The suite uses the Compose database by default; `DATABASE_URL` can point to another test database. It is not part of `pnpm test`, because it needs the browser download.
- `pnpm smoke:api` checks the built API (`apps/api/dist/main.js`, so run `pnpm build` first): it must exit with code 1 on an invalid configuration, answer `GET /health` with 200, and stop on SIGTERM.
- `pnpm lint` runs Oxlint on the whole repository with one root configuration (`.oxlintrc.json`, `correctness` rules as errors), including React rules for `apps/web`, Node rules for `apps/api`, and import restrictions: `packages/domain` cannot import UI or server frameworks, Node built-ins, or applications, and in `apps/web` only the seed game package source and tests may import `@stats/test-fixtures`. It also applies four SonarJS rules (loaded as an Oxlint JS plugin, which is in alpha) to `apps/`, `packages/`, and `scripts/`: `cognitive-complexity` (max 15), `no-duplicate-string` (threshold 3, not applied to tests), `no-identical-functions`, and `no-nested-conditional` (warning only). `eslint-plugin-sonarjs` declares `eslint` as a peer dependency, so pnpm installs ESLint transitively. It is not used for linting.
- `pnpm format:check` verifies Oxfmt formatting without modifying files. `pnpm format` rewrites files. `docs/`, `.github/`, and the generated Drizzle migrations in `apps/api/drizzle/` are not formatted.
- `pnpm knip` reports unused files, exports, and dependencies, including the `@stats/*` workspace dependencies. It prints a hint about the `.css` extension in `knip.json`, which lets it follow `@import "tailwindcss"`; the hint is not an error.
- `pnpm audit:deps` audits all dependencies, including devDependencies, against the npm advisory database and fails on high or critical vulnerabilities. It needs network access and is not part of the pre-commit hook.
- `pnpm typecheck` runs `tsc` with the strict shared configuration in every workspace.
- `pnpm check:boundaries` injects temporary imports and confirms that type checking rejects the forbidden ones (for example `react` or an app import inside `packages/domain`) and accepts the allowed app-to-package imports.
- `pnpm check:quality` injects temporary invalid and badly formatted code and confirms that Oxlint and Oxfmt reject it, and that valid code passes.

## Pre-commit hook

`pnpm install` installs a Lefthook `pre-commit` hook (`lefthook.yml`) through the `prepare` script. On every commit it runs Oxfmt and Oxlint on the staged files, then type checking and Knip on the whole repository. A failing check blocks the commit.

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request to `dev` and `main`. It installs dependencies from the lockfile and runs these jobs in parallel:

- `quality`: formatting, lint, type check, boundary checks, quality checks, and Knip.
- `test`: `pnpm test` (unit, API integration, and web component tests), with a PostgreSQL 18 service so the database suites run.
- `e2e`: Playwright end-to-end tests in Chromium, against the production build of the web app.
- `build`: `pnpm build` for both apps, then `pnpm smoke:api` on the built API.
- `audit`: the dependency vulnerability audit.
- `ci`: a single result that fails when any job above fails, is cancelled, or is skipped. Use this as the required status check.

Third-party actions are pinned to full commit SHAs, and Dependabot keeps them up to date. The shared setup steps (pnpm, Node.js 24, cached install) live in `.github/actions/setup`.

## Dependency updates

Dependabot (`.github/dependabot.yml`) opens a grouped pull request for minor and patch updates every Monday, for npm dependencies and GitHub Actions. Major updates arrive as separate pull requests. Dependabot alerts and security updates are enabled for the repository.

## Repository structure

```text
.
├── apps/
│   ├── web/              @stats/web: Statika (React, Vite, Tailwind CSS)
│   └── api/              @stats/api: NestJS API, bundled with tsdown
├── packages/
│   ├── domain/           @stats/domain
│   ├── contracts/        @stats/contracts
│   └── test-fixtures/    @stats/test-fixtures
├── docs/
├── scripts/              boundary, quality, and API smoke checks
├── compose.yaml          local PostgreSQL for the API tests
├── vitest.config.ts      unit, api, and web test projects
├── package.json
└── pnpm-workspace.yaml
```

Packages export their TypeScript source (`src/index.ts`) and are bundled by the apps. Shared TypeScript settings live in `tsconfig.base.json`, extended by `tsconfig.lib.json`, `tsconfig.web.json`, and `tsconfig.api.json`; every workspace uses `moduleResolution: "Bundler"`.

| Workspace                | Responsibility                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------- |
| `apps/web`               | Statika, the capture and review client: React and Vite, Tailwind CSS, React Router; a PWA from ISSUE-024 |
| `apps/api`               | Server application: NestJS, PostgreSQL through Drizzle ORM and node-postgres                             |
| `packages/domain`        | Pure TypeScript domain engine shared by browser and server                                               |
| `packages/contracts`     | Runtime-validated contracts (Zod), returning `ContractResult` values                                     |
| `packages/test-fixtures` | Shared reference game and test data                                                                      |

Both apps depend on `@stats/domain` and `@stats/contracts`. `@stats/contracts` depends on `@stats/domain`, and `@stats/test-fixtures` depends on both packages, all using `workspace:*`. `apps/api` uses `@stats/test-fixtures` in its tests only. `apps/web` depends on it only through the seed game package source, which ISSUE-027 replaces with the game package endpoint.

## Documentation

- [Project and scope](docs/project.md): product problem, users, delivery stages, and risks
- [Getting started](docs/getting-started.md): the first development slice
- [AI-assisted development](docs/development/ai-workflow.md): TDD workflow and usage pilot
- [Technical architecture](docs/technical/architecture.md), [domain model](docs/technical/domain-model.md), and [synchronization](docs/technical/synchronization.md)
- [Use cases](docs/use-cases.md), [personas](docs/personas.md), and [market](docs/market.md)
- [Field capture](docs/field-capture.md) and [Mexican stat sheet](docs/mexican-stat-sheet.md)
- [Design system](docs/ux/design-system.md): tokens, states, and shared web components
- Decision records:
  - [ADR-001](docs/adr/ADR-001-choix-techniques-plateforme-statistiques.md): technical choices for the platform
  - [ADR-002](docs/adr/ADR-002-segmented-play-observation.md): segmented play observation from the first payload version
  - [ADR-003](docs/adr/ADR-003-runtime-schema-library.md): Zod as the runtime schema library for contracts
  - [ADR-004](docs/adr/ADR-004-postgresql-access.md): PostgreSQL access with Drizzle ORM
  - [ADR-005](docs/adr/ADR-005-web-styling-tailwind.md): web styling with Tailwind CSS
  - [ADR-006](docs/adr/ADR-006-web-routing-react-router.md): web routing with React Router in library mode
  - [ADR-007](docs/adr/ADR-007-resource-oriented-play-api.md): resource-oriented play API
  - [ADR-008](docs/adr/ADR-008-openapi-contract-and-api-reference.md): OpenAPI contract and API reference
  - [ADR-009](docs/adr/ADR-009-web-component-primitives.md): web component primitives, icons, and typeface
