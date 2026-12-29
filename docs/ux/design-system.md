# Design System

- **Issue:** #93 (`ISSUE-070`)
- **Source:** tokens in `apps/web/src/styles.css`, components in `apps/web/src/shared/components/`
- **Related:** [ADR-005](../adr/ADR-005-web-styling-tailwind.md) for Tailwind and tokens, [ADR-009](../adr/ADR-009-web-component-primitives.md) for primitives, icons, and the typeface, [Target capture flows](capture-flows.md)

This page explains how to use the design system. The code is the reference for exact values.

## Gallery

The gallery shows every shared component with its states. Start the web app and open `http://localhost:5173/design-system.html`:

```sh
pnpm --filter @stats/web dev
```

Only the development server and the end-to-end build serve it; the production build does not contain it. `apps/web/e2e/design-system.spec.ts` checks it with axe, on a phone and a tablet and in both contrast modes, and also checks touch targets and keyboard behavior. Its source is `apps/web/e2e/design-system/gallery.tsx`.

## Color

Use tokens through Tailwind utilities, such as `bg-surface` or `text-error`, never raw palette colors. `canvas` is the page background and `surface` the background of panels and controls. `divider` is decorative only.

Text needs at least 4.5:1 and control borders 3:1. High contrast raises these targets to 7:1 and 4.5:1.

| Color | On | Use | Standard | High contrast |
| --- | --- | --- | ---: | ---: |
| `ink` | `canvas` | Main text, and the background of the primary button | 17.0:1 | 21.0:1 |
| `muted` | `canvas` | Secondary text | 7.2:1 | 14.6:1 |
| `control` | `canvas` | Border of a button or a field | 4.5:1 | 21.0:1 |
| `action` | `canvas` | Selection and focus, never a state | 6.4:1 | 10.3:1 |
| `success` | `canvas` | Text: done | 7.3:1 | 9.7:1 |
| `attention` | `canvas` | Text: someone has to complete it | 6.7:1 | 9.0:1 |
| `error` | `canvas` | Text: error or conflict | 7.9:1 | 10.0:1 |
| `neutral` | `canvas` | Text: nothing to do | 9.8:1 | 21.0:1 |
| `on-success-soft` | `success-soft` | Badge: done | 7.2:1 | 9.7:1 |
| `on-attention-soft` | `attention-soft` | Badge: to complete | 6.8:1 | 9.0:1 |
| `on-error-soft` | `error-soft` | Badge: conflict | 7.5:1 | 10.0:1 |
| `on-neutral-soft` | `neutral-soft` | Badge: nothing to do | 9.4:1 | 21.0:1 |

Each tone has three tokens, for example `error` for text on the page, `error-soft` for a badge background, and `on-error-soft` for the text of that badge. Do not mix them: in high contrast, `on-error-soft` is white and would disappear on the page.

Rules:

- Color never carries a meaning alone; a text or an icon always accompanies it.
- Blue means selected or focused. It is never a state.
- Team colors appear only beside the team name, never as a state.
- A loss of yards is not an error and is not red.

## High contrast

`data-contrast="high"` on the root element replaces the token values for outdoor use. `ContrastToggle` sets it, starts from the system preference, and keeps the operator's choice on the device. A component that uses only tokens needs no code of its own for this mode.

## Type, size, and shape

| Element | Rule |
| --- | --- |
| Typeface | Atkinson Hyperlegible Next, with tabular figures everywhere |
| Body and fields | 16 px; phones zoom into smaller fields |
| Smallest text | 14 px (`text-sm`) |
| Touch target | 48 px (`min-h-touch`, `min-w-touch`); 64 px for frequent capture controls (`min-h-touch-lg`) |
| Space between targets | At least 8 px |
| Radius | 4 px for controls (`rounded-control`), 8 px for panels (`rounded-panel`) |
| Elevation | Borders instead of shadows; a dark veil behind dialogs |
| Focus | A 3 px outline, 2 px away from the control |

## States

`StatusBadge` gives each state of the [domain model](../technical/domain-model.md) one treatment. A dashed border means that the state is not final.

| Dimension | Neutral | Attention | Error | Success |
| --- | --- | --- | --- | --- |
| `completeness` | Minimal details (dashed) | Needs details | | Details complete |
| `review` | Draft (dashed) | Needs review | | Confirmed |
| `sync` | Local, Pending | | Conflict | Synced |
| `capture` | In progress, Closed | | | |
| `result` | Provisional (dashed) | | | Validated |
| `certainty` | | Uncertain | | |

"Details complete" is not shortened to "Complete", which already means a complete pass. A new state needs a label and a treatment, or the typecheck fails.

## Components

| Component | Use | States |
| --- | --- | --- |
| `Button` | An action named by its text, with an optional icon | `default`, `primary`, `danger`; `large`; `pressed`; `disabled` |
| `IconButton` | A universal gesture, such as close, delete a digit, retry, or edit a row; `label` is required | Default, `disabled` |
| `Input` | A text field with its visible label | `hint`, `error`, `disabled` |
| `StatusBadge` | A state of the domain model | See above |
| `List`, `ListItem` | A named list of rows; `ordered` when the position has a meaning | |
| `Tabs` | Views of the same content, one at a time | Selected, focused |
| `Dialog` | A task over the page | Open, closed |

Notes:

- Use one `primary` button per view.
- Set `pressed` only on a button that can be selected; `false` also announces a state.
- `Dialog` is controlled by its owner. `onClose` is a request: leave `open` unchanged to confirm the loss of unsaved changes first.
- Import these components, never Base UI directly.

### Keyboard

| Component | Keys |
| --- | --- |
| `Button`, `IconButton` | `Enter` or `Space` activates |
| `Tabs` | `←` and `→` change tab, `Home` and `End` go to the first and last; the tabs are one stop in the tab order |
| `Dialog` | `Tab` stays inside; `Escape` closes and returns the focus to the control that opened it |

## Add or change a component

1. Write its test in `apps/web/src/shared/components/`.
2. Build it with tokens only.
3. Add it to the gallery with every state, and to `COMPONENTS` in `design-system.spec.ts`.
4. Update this page.

Capture-specific components are built on top of these in #94 (`ISSUE-071`).
