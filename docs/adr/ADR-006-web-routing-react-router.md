# ADR-006 — Web Routing with React Router in Library Mode

- **Date:** 3 December 2026
- **Status:** Accepted for the prototype
- **Scope:** Client-side routes of `apps/web`
- **Related:** [ADR-001](ADR-001-choix-techniques-plateforme-statistiques.md), [ADR-005](ADR-005-web-styling-tailwind.md), [Architecture](../technical/architecture.md), [Synchronization](../technical/synchronization.md)

## Context

ADR-001 accepted a React and Vite progressive web app but did not choose how screens are addressed. The first screen (ISSUE-017) needs a URL per game, `/games/:gameId/capture`, and `/` redirects to the reference game until games can be chosen.

The routing choice has to fit the rest of the web client:

- Data loading already has its own port and outcome type: `loadGame` and `GamePackageSource` return a `LoadedGame`, and IndexedDB storage arrives with ISSUE-023. A router should only match URLs and render screens, not own data loading or caching.
- The app is a static Vite build served by `vite preview` in tests and later by a static host. There is no server rendering.
- Offline capture (ISSUE-024) means a reload of any route must work from the service worker, so routes must be plain client-side URLs.
- Few routes are planned for the prototype: capture, review, and closing a game.

## Decision

1. **Use React Router in library mode.** `react-router` (8.5) is a dependency of `@stats/web`. Routes are declared in JSX with `BrowserRouter`, `Routes`, and `Route`; URL parameters are read with `useParams`, and redirects use `Navigate`.
2. **No data routers and no framework mode.** `createBrowserRouter`, `RouterProvider`, route loaders and actions, and the React Router Vite plugin are not used. Screens receive already-loaded data; a route component calls the application's own functions, such as `loadGame`, and passes the result to a presentational screen.
3. **Routes are built in one place.** Route paths and the functions that build them live next to the route declarations in `src/app.tsx`. Screens do not build URLs by hand.
4. **Every route is a client-side URL.** The host and the service worker serve `index.html` for any unknown path (recorded in ISSUE-033 and ISSUE-024).

## Consequences

- Route components own their loading state with React state and effects; when that grows (for example, retry or refresh), it is extracted into the application layer, not into router loaders.
- Moving to data routers or framework mode later would be a new decision. Library mode is the smallest part of React Router and is supported in the current major version.
- React Router adds to the main bundle. The first screen's bundle is about 367 kB (114 kB gzipped), including React and the contracts.
- Navigation is tested end to end with Playwright against the production build (`apps/web/e2e/live-capture.spec.ts`), at phone, tablet, and desktop widths.

## Rejected alternatives

- **Hand-written router:** no dependency for two routes, but URL matching, parameter decoding, history updates, redirects, and link handling would all be written and tested here, and grow with each screen.
- **TanStack Router:** fully typed routes and search parameters, but it is built around its own loaders, caching, and code generation for file-based routes. That duplicates the loading model the app already has (`GamePackageSource`, and Dexie later) and adds more setup than the prototype needs.
