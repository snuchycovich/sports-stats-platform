# Sports Statistics Platform

## Stack

pnpm TypeScript monorepo:

- `apps/web`: React, Vite, PWA
- `apps/api`: NestJS
- `packages/domain`: pure domain engine
- `packages/contracts`: shared runtime schemas
- `packages/test-fixtures`: shared test data

## Architecture

- Keep `packages/domain` deterministic and independent of frameworks, I/O, time, and persistence.
- Validate external data at runtime through shared contracts.
- Applications may depend on packages; packages must not depend on applications.
- Preserve ADR history and keep changes inside the current issue scope.

## Workflow

- Deliver the smallest change that satisfies the issue.
- Do not commit or push unless explicitly requested.
- Use English for code comments, tests, documentation, issue drafts, implementation plans, and generated prompts.
- When you need the user to make a decision, give approval, or verify a result, write the request and its immediate context in Spanish. This includes asking for approval of a TDD RED before proceeding to GREEN. Keep code identifiers, commands, and exact error messages in their original form.
- Start with the issue, the relevant documentation sections, and tests at the affected entry point. Search for symbols and inspect the scoped diff before reading larger files. Broaden the scope when resolving a dependency, failure, or ambiguity.
- Keep cycle reports to changed paths, commands and results, and remaining blockers. Include the relevant assertion or error for failed checks.

## TDD

All code changes follow TDD. Documentation and configuration-only changes get no artificial tests.

- Red: write only the test, run it, and confirm it fails for the expected reason (missing module or wrong behavior, not a syntax or import-path error). Stop for review unless asked to continue.
- Green: implement the minimum code to pass. Never modify a test to make it pass; if a test looks wrong, stop and explain.
- Refactor only with tests green, and keep every earlier test green.
- Type-only changes are tested with Vitest `expectTypeOf` and `// @ts-expect-error`; their red signal is the package typecheck.

## Checks

Use root pnpm scripts and run the smallest relevant set.

For each TDD step, run `pnpm --filter <package> typecheck` for the affected package and select the suite by the test entry point.

| Test location or behavior                               | Root command     |
| ------------------------------------------------------- | ---------------- |
| Package unit tests and API unit tests                   | `pnpm test:unit` |
| API integration tests (`apps/api/src/**/*.int.test.ts`) | `pnpm test:api`  |
| Web logic and component tests in jsdom                  | `pnpm test:web`  |
| Browser flows against the production web build          | `pnpm test:e2e`  |

For a focused RED or GREEN run, append the test file path to its Vitest suite, for example `pnpm test:api apps/api/src/health/health.int.test.ts`. If changes affect several entry points, run their corresponding suites before handover.

- Before handing over an issue: also `pnpm lint`, `pnpm format:check`, `pnpm check:boundaries`, and `pnpm knip`.
- Applications bundle the workspace packages together with those packages' own dependencies (Vite for `apps/web`, tsdown for `apps/api`); only an app's declared dependencies stay external. `packages/*` export their TypeScript source and are never built on their own, so keep `moduleResolution: "Bundler"` and extensionless imports.
- Any change to a build must pass the API smoke test (build, start `dist/main.js`, `GET /health` returns 200), locally and in the CI `build` job.

## Domain conventions (`packages/domain`)

- Type aliases and discriminated unions; no classes or enums.
- Properties and arrays are readonly; values are plain JSON-serializable data (no `Date`, `Map`, `Set`, class instances, or undefined-valued keys).
- Respect `exactOptionalPropertyTypes`: omit optional keys rather than setting `undefined`; build them with conditional spreads.
- Functions are pure and deterministic: no I/O, time, randomness, input mutation, or exceptions; return result unions instead of throwing.
- One module per concept in `src/`, tested by a sibling `*.test.ts` and re-exported from `src/index.ts`.
- Public types carry a TSDoc link to the `docs/` section they implement.

## Documentation

- Use `docs/technical/architecture.md` for boundaries.
- Use `docs/technical/domain-model.md` for domain changes.
- Use `docs/getting-started.md` for the current delivery slice.
