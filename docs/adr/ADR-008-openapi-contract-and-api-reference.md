# ADR-008 — OpenAPI Contract and API Reference Viewer

- **Date:** 15 December 2026
- **Status:** Accepted for the prototype
- **Scope:** Machine-readable description of the `apps/api` HTTP interface and the page that displays it
- **Related:** [ADR-003](ADR-003-runtime-schema-library.md), [ADR-007](ADR-007-resource-oriented-play-api.md), [Architecture](../technical/architecture.md)

## Context

ADR-007 makes the play API public: scoreboards, import tools, and federation systems may call it without the web app. They need a description of the routes, bodies, headers, status codes, and error formats that they can read and generate clients from. Developers also need a page where they can browse and try the API.

The request bodies are validated by the shared contracts in `packages/contracts`, not by NestJS DTO classes: controllers receive `unknown` and call the parse functions (ADR-003). The usual NestJS approach, `@nestjs/swagger`, derives schemas from decorated DTO classes. It would find nothing to describe, and hand-written decorators would duplicate the contracts and drift from them.

Zod 4 converts a schema to JSON Schema (`z.toJSONSchema()`), by default in the 2020-12 dialect that OpenAPI 3.1 uses for its schema objects. The result is plain JSON data and exposes no library type. Refinements, such as target, revision, and yardage checks, have no JSON Schema equivalent and are not part of the conversion.

The display is a separate concern from the description. Several viewers read the same OpenAPI document: Swagger UI, Scalar, Redoc, and the importers of HTTP clients such as Bruno or Postman. Scalar was chosen for the page: it has an official NestJS integration (`@scalar/nestjs-api-reference`), native dark mode, a built-in HTTP client, and generated request examples in several languages.

## Decision

1. **The API is described by an OpenAPI 3.1 document.** It is the published contract of the HTTP interface, served as JSON at `GET /openapi.json`.
2. **Body schemas come from the shared contracts.** `packages/contracts` exports JSON Schemas generated from the same schemas that parse requests, as plain data. The API places them in `components.schemas` and references them from operations. A body schema is never written by hand in the API. Rules that JSON Schema cannot express are described in the operation text and in its documented error responses.
3. **The document is plain data built by the API, independent of any viewer and of `@nestjs/swagger`.** An `openapi` module in `apps/api` assembles paths, parameters, headers, responses, and the contract schemas into the document, and a controller serves it. It imports neither the viewer nor any documentation decorator.
4. **The viewer is a replaceable adapter.** An `api-reference` module serves the Scalar page at `GET /docs`. Its only input is the URL of the document, `/openapi.json`. It shares no code or types with the `openapi` module, so replacing Scalar with Swagger UI or Redoc changes that module alone, and removing it leaves the contract untouched.
5. **The viewer is self-hosted.** The page loads Scalar's single-file browser bundle from the installed `@scalar/api-reference` package, served by the API at `GET /docs/scalar.js`, never from a CDN. Scalar's default fonts, telemetry, agent, and MCP features are turned off, so the page only calls the API itself.
6. **Tests keep the document truthful.** Integration tests check that the document is valid OpenAPI 3.1, that it lists exactly the API's operations with their status codes, that its body schemas accept and reject the same payloads as the contract parse functions, and that real error responses match their documented schemas.
7. **The routes are served in every environment during the prototype.** Their exposure is revisited with authentication (ISSUE-035, ISSUE-036). None of them is part of the document itself.

## Consequences

- Clients can generate code or import the API into an HTTP client from `/openapi.json` without using the page.
- A change to a contract schema changes the documented schema with no extra step. A new route, status code, or header must be added to the document, and the tests fail until it is.
- `packages/contracts` gains JSON Schema exports and keeps Zod private. Their shape follows Zod's conversion; an upgrade of Zod is checked against the documentation tests as well.
- Rules beyond JSON Schema, such as the yardage limit that depends on the game's ruleset, are documented in prose and by example errors, not enforced by the schemas a client generator sees.
- `/docs` works without internet access and pins the viewer to the installed version. The cost is a larger installation: `@scalar/api-reference` and its Vue dependencies are runtime dependencies of `@stats/api`, and the browser bundle is about 5 MB. Upgrading Scalar is a deliberate dependency update.
- `@scalar/nestjs-api-reference` and `@scalar/api-reference` are declared dependencies of `@stats/api`, so they stay outside the tsdown bundle, and the API smoke test covers the build.

## Rejected alternatives

- **`@nestjs/swagger` with DTO classes:** the common NestJS path, but it needs classes mirroring every contract schema and ties the description to decorators in controllers. Its `SwaggerModule` also couples the document to the Swagger UI page.
- **A hand-written static `openapi.yaml`:** simple and viewer-neutral, but every body schema would duplicate the contracts and drift without a test catching it.
- **Swagger UI:** mature and already known to the team. The goal is to evaluate Scalar, and decision 4 keeps switching cheap.
- **Loading Scalar from its CDN:** the integration's default and the lightest installation, but the page would depend on a third-party host being reachable and on whatever version it serves.
