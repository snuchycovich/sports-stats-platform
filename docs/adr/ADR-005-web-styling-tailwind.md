# ADR-005 — Web Styling with Tailwind CSS

- **Date:** 3 December 2026
- **Status:** Accepted for the prototype
- **Scope:** Styling of `apps/web`: CSS toolchain, design tokens, and how styles are tested
- **Related:** [ADR-001](ADR-001-choix-techniques-plateforme-statistiques.md), [Architecture](../technical/architecture.md), [Field capture](../field-capture.md), [Getting started](../getting-started.md)

## Context

ADR-001 accepted a React and Vite progressive web app for the web client but did not choose how it is styled. Tailwind CSS was introduced with the first screen (ISSUE-017) without a recorded decision; this ADR records it after the fact. ADR-001 is not changed.

The capture screen sets concrete requirements:

- Live Capture runs on phones, tablets, and desktops, and frequent actions need **large touch targets** ([field capture](../field-capture.md)).
- The screen must show possession, **provisional** results, and errors distinctly and consistently, alongside separate completeness, review, and synchronization states ([getting started](../getting-started.md)).
- The application must load offline, so styles have to ship as **built, cacheable assets** with no runtime CDN or network font dependency.
- The PWA is used on phones, so CSS and JavaScript size matter.

## Decision

1. **Use Tailwind CSS v4 with the official Vite plugin.** `tailwindcss` and `@tailwindcss/vite` (4.3) are dev dependencies of `@stats/web`, and `tailwindcss()` is registered in `apps/web/vite.config.ts` next to the React plugin. `@tailwindcss/vite` supports Vite 8, so no PostCSS setup is needed.
2. **Configuration is CSS-first.** There is no `tailwind.config.js` and no PostCSS configuration. `apps/web/src/styles.css` starts with `@import "tailwindcss";` and is imported once, in `src/main.tsx`.
3. **Design tokens live in `styles.css`, under `@theme`.** The first tokens are `--color-possession`, `--color-provisional`, `--color-error`, and `--spacing-touch` (3rem, 48 px). Each one generates utilities, such as `bg-possession`, `text-provisional`, `border-error`, or `min-h-touch`. Screens use these tokens instead of raw palette colors or pixel sizes for these meanings, so a change of color or target size is made in one place.
4. **Components are styled with utility classes in JSX.** When the same class list repeats, it is extracted into a React component, not into a custom CSS class.
5. **Styles are tested on the production build.** Component tests run in jsdom, where CSS imports resolve to empty modules, so they do not depend on Tailwind. The Playwright tests run against `vite build && vite preview`, and `apps/web/e2e/app-starts.spec.ts` checks that a Tailwind utility from the built stylesheet sets the computed style.

## Consequences

- Tailwind runs only at build time and adds no runtime JavaScript. The first screen ships about 5.8 kB of CSS (1.8 kB gzipped), as a hashed asset that the service worker can cache (ISSUE-024).
- Markup carries long class lists. Reviews should look for repeated lists to extract into components.
- The meaning of a color is defined once. Adding a status color means adding a token to `@theme`, not choosing a palette shade in a component.
- Tailwind's base styles (Preflight) reset browser defaults; for example, headings are unstyled until a utility is applied.
- knip follows `@import "tailwindcss"` only because `.css` is part of the apps' project files in `knip.json`. It reports a configuration hint about the `.css` extension, which is not an error.
- Tailwind is upgraded deliberately. A new Vite major version needs `@tailwindcss/vite` support first; the fallback is `@tailwindcss/postcss`.

## Rejected alternatives

- **Plain CSS or CSS Modules:** no extra dependency, but tokens would be CSS variables used by hand-written classes in many files, and nothing generates consistent spacing, sizing, and responsive variants.
- **CSS-in-JS with a runtime (styled-components, Emotion):** styles are computed in the browser, which adds JavaScript and work on every render on the phones that run Live Capture.
- **A component library (MUI, Chakra UI):** fast to start, but heavier on the PWA bundle, and its visual language and touch sizes would have to be overridden to meet the capture requirements.
- **Tailwind v3 with `tailwind.config.js` and PostCSS:** the previous major version, with JavaScript configuration and an extra build step. Version 4 keeps tokens and configuration in the stylesheet.
