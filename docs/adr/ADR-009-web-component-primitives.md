# ADR-009 — Web Component Primitives, Icons, and Typeface

- **Date:** 29 December 2026
- **Status:** Accepted
- **Scope:** Building blocks of the design system in `apps/web`: interactive primitives, icons, and the interface typeface
- **Related:** [ADR-005](ADR-005-web-styling-tailwind.md), [Capture UX audit](../ux/capture-audit.md), [Target capture flows](../ux/capture-flows.md), [Domain model](../technical/domain-model.md)

## Context

ADR-005 chose Tailwind CSS and design tokens but did not choose component primitives, icons, or a typeface. The design system (ISSUE-070) needs buttons, inputs, dialogs, badges, tabs, and lists. ADR-005 is not changed.

The capture flows set concrete requirements:

- Statistics, plays, corrections, and game information open in **dialogs** that close with a button, `Escape`, or a tap outside, and return focus to the control that opened them.
- The client is used **outdoors**, by touch and by keyboard. No meaning may depend on color alone.
- Jersey numbers must not be confused at a glance, and changing numbers must not move the layout.
- The application must work **offline**, so scripts, icons, and fonts ship with the build.
- Bundle size matters on phones.

## Decision

1. **Use Base UI for dialogs and tabs.** `@base-ui/react` provides unstyled React components, which are styled with Tailwind utilities and the tokens of `styles.css`. It is imported by component, such as `@base-ui/react/dialog`, and added when the first of these components is built.
2. **Use native HTML for everything else.** Buttons, inputs, badges, and lists are native elements in small React components. Another Base UI component is used only when the native element cannot meet a requirement, such as a searchable player list.
3. **Wrap primitives in `src/shared/components`.** Features import the application's components, never Base UI directly, so the library can be replaced in one place.
4. **Use Lucide for icons.** `lucide-react` icons are imported by name and rendered as inline SVG. Its `football` icon shows a soccer ball and is not used; an American football is drawn for the application when a screen needs one.
5. **Icons accompany text.** The following rules apply:
   - Play actions, navigation, and states show an icon and a short text.
   - Only universal gestures, such as close, delete a digit, retry, or edit a row, may use an icon alone.
   - An icon is hidden from assistive technology with `aria-hidden="true"`. An icon-only button has an `aria-label`; a button with visible text does not need one.
   - `title` is optional help for mouse users and never the only name of a control. `alt` is for images only.
   - Downs, yards, and jersey numbers are shown as text.
6. **Use Atkinson Hyperlegible Next as the only typeface.** It is designed for readers with low vision and has clearly distinct figures. The variable Latin file comes from `@fontsource-variable/atkinson-hyperlegible-next` and is served with the application. Figures are tabular everywhere.

## Consequences

- Focus trapping, focus return, and arrow-key navigation come from a maintained library. Component tests still check the behavior the application depends on.
- Base UI has a real cost. Dialog and Tabs together add about 92 kB (32 kB gzipped) before sharing code with the application, measured with version 1.10.0 on 29 December 2026. The production bundle is measured again when they are added.
- The typeface adds one file of 33 kB, which the service worker precaches. Characters outside the Latin file fall back to the system font.
- Each Lucide icon adds only its own drawing, because unused icons are removed from the build.
- The licenses are MIT for Base UI, ISC for Lucide, and OFL-1.1 for the typeface.
- Playwright checks the font, contrast, and touch targets on the production build, as ADR-005 requires. jsdom tests check names, roles, and states.

This decision is reviewed if Base UI becomes unmaintained, or if the bundle makes the first load too slow on target devices.

## Rejected alternatives

- **React Aria Components:** strong accessibility and internationalization, but a broader API than the two components needed here, and a larger measured cost of about 139 kB (44 kB gzipped).
- **Radix UI:** mature and slightly smaller, at about 79 kB (27 kB gzipped) for the same two components. Base UI was preferred for its more active development and wider component set.
- **Native `<dialog>` and hand-written tabs:** the lightest option, with focus handling and `Escape` provided by the browser for modal dialogs. Tab navigation, closing on an outside tap, and confirming unsaved changes would be written and tested here. It remains the fallback if bundle size becomes a problem.
- **A styled component library:** already rejected in ADR-005.
- **Icons without text:** no common symbol exists for an incomplete pass or a kneel-down, so operators would have to learn them during a game.
- **Chivo with Geist:** two files of about 67 kB in total, for a more athletic look but less distinct figures.
- **System fonts:** no download, but figures and widths differ between devices, which makes layouts harder to test.
