# Design System

- **Issue:** #93 (`ISSUE-070`)
- **Source:** tokens in `apps/web/src/styles.css`, components in `apps/web/src/shared/components/`
- **Related:** [ADR-005](../adr/ADR-005-web-styling-tailwind.md) for Tailwind and tokens, [ADR-009](../adr/ADR-009-web-component-primitives.md) for primitives, icons, and the typeface, [Target capture flows](capture-flows.md)

This page explains how to use the design system. The code is the reference for exact values.

## Gallery

The gallery shows every shared and capture component with its states. Start the web app and open `http://localhost:5173/design-system.html`:

```sh
pnpm --filter @stats/web dev
```

Only the development server and the end-to-end build serve it; the production build does not contain it. `apps/web/e2e/design-system.spec.ts` checks it with axe, on a phone, a tablet, and a desktop and in both contrast modes, and also checks touch targets and keyboard behavior. Its source is `apps/web/e2e/design-system/gallery.tsx`.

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

1. Write its test in `apps/web/src/shared/components/`, or in `apps/web/src/features/live-capture/components/capture/` for a capture component.
2. Build it with tokens only.
3. Add it to the gallery with every state, and to `COMPONENTS` or `CAPTURE_COMPONENTS` in `design-system.spec.ts`.
4. Update this page.

## Capture components

Built on the shared components in #94 (`ISSUE-071`) for the zones of [Flow 2](capture-flows.md#flow-2--capture-a-play). They are in `apps/web/src/features/live-capture/components/capture/`. They show states that the domain and the synchronization give them, and never compute those states again.

| Component | Use | States and options |
| --- | --- | --- |
| `SituationBar` | Header: teams, possession, down and distance, ball position | Unknown situation; optional period, clock, and score; optional edit actions for the situation and the period |
| `ActionPad` | Plays zone: Rush, Complete, Incomplete, and More with Kneel-down and Spike; two columns on a phone, four from a tablet | Selected play (`pressed`); More shown |
| `PlayerPicker` | Players zone: one player slot, under its visible name | Suggestions from `suggestPlayers`, after the current player when it is not suggested; a jersey number that filters them; an unresolved number; All players, searched by number or by name without case or accents; optional on-field players |
| `Keypad` | Digits, delete, and an optional sign, for yards and jersey numbers | With or without sign; `disabled` |
| `YardsInput` | Yards zone: quick values and the keypad | Loss; `disabled` |
| `PlayTimeline` | The plays in order with their states | Completeness, review, sync, uncertainty, conflict explanation; optional review action |
| `UncertaintyBadges` | The reasons from `listPlayUncertainty` that keep one play uncertain | Every `UncertaintyReason`; a conflict in the error tone |

Notes:

- The clock is optional. Capture is not linked to the officials' clock, so `SituationBar` shows it only when the operator gives it, and nothing requires it.
- Period, clock, score, and on-field players are props that the screen passes when it knows them; the domain does not compute them yet.
- `YardsInput` and `PlayerPicker` take keys in a field with `inputMode="none"`, so frequent entry never opens the device keyboard.
- The gallery shows the `SituationBar` examples in tabs, because each bar is a `Situation` landmark and a page may have only one.

### Capture keyboard

| Component | Keys |
| --- | --- |
| `ActionPad` | `R` Rush, `C` Complete, `I` Incomplete, outside text fields and dialogs; with More shown, a shortcut returns to the frequent plays and focuses More |
| `YardsInput` | Digits, `-` to change the sign, `Backspace`, and `Enter` to submit |
| `PlayerPicker` | Digits filter by jersey number, and a leading zero is dropped (`07` is 7, `0` alone is 0); two digits on the roster select at once; `Backspace`; `Enter` selects the exact number, or uses it as unresolved; after a choice from a typed number, the focus returns to the jersey number |
