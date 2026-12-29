# Capture UX Audit

- **Date:** 29 December 2026
- **Issue:** #92 (`ISSUE-069`)
- **Scope:** the prototype web client at `64d23fe`, compared with [Field capture](../field-capture.md), [Use cases](../use-cases.md), and [Personas](../personas.md)
- **Method:** code and test review. No timing and no operator observation yet; the test session in [Capture flows](capture-flows.md#test-session) covers those.

## Capture conditions

These conditions are design assumptions to confirm with testers.

| Condition | Consequence for the design |
| --- | --- |
| Outdoors, often in direct sunlight | High contrast, large figures, and no meaning carried by color alone |
| Tablet held in both hands or laid on a table | Frequent controls stay in fixed places, so the operator can press them without searching |
| The operator watches the field, not the screen | Few touches, and a play summary readable at a glance |
| The next snap does not wait | Saving never waits for the network, a complete identity, or a confirmation step |
| Cold, rain, or gloves | Targets of at least 48 px with space between them |
| Unreliable network | Local saving is the normal case, not an error state |
| A jersey number is often all the operator sees | Entry starts from the number; the name is a confirmation |

## Findings

Severity: **A** prevents live capture at game speed, **B** slows it down or risks wrong data, **C** is a gap to plan.

### Speed

| ID | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| S1 | A | The entry form comes after the retry button, status, teams, situation, package details, statistics tables, and issues. On a tablet the operator has to scroll to reach it. | `ReadyGame.tsx`, `LiveCaptureScreen.tsx` |
| S2 | A | The form moves. Each new player line or issue lengthens the blocks above it. | `StatisticsTables.tsx`, `EngineIssues.tsx` |
| S3 | A | The form closes after every save, so each play starts by opening it again. | `PlayEntry.tsx`, `closeEntry` |
| S4 | B | Nothing is carried over from the previous play. The quarterback is selected again for each pass. | `PassEntry.tsx`, `emptyFields` |
| S5 | B | An incomplete pass takes two choices: Pass, then the Incomplete option. | `PassEntry.tsx` |
| S6 | B | A correction always needs a typed reason, even for the play just saved. | `ReviewEntry.tsx`, `reasonBlank` |

### Touch

| ID | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| T1 | A | Players are chosen in a native select that lists the whole roster, without search, recent players, or positions. | `RushEntry.tsx`, `PassEntry.tsx` |
| T2 | A | Yards use a native number field. The on-screen keyboard covers part of the screen, and some numeric keyboards have no minus sign. | `RushEntry.tsx`, `PassEntry.tsx` |
| T3 | B | Finding a roster player by number and typing an unresolved number are two separate fields. A known number typed in the second one is saved as unresolved. | `RushEntry.tsx`, `toDraft` |
| T4 | C | The client has no web app manifest, so it cannot be installed with one, and the browser bars take height from the capture screen. | `apps/web/index.html`, `vite.config.ts` |

### Keyboard

| ID | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| K1 | B | Only `R` and `P` exist. No shortcut covers the pass outcome, the latest play, or the lists. | `PlayEntry.tsx` |
| K2 | B | Focus starts on the player select, so typing a jersey number does not find a player by number. | `RushEntry.tsx`, `PassEntry.tsx` |

### Offline and synchronization

| ID | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| O1 | — | Local saving, restoring after a reload, and automatic sending already work and must be preserved. | `restore-capture.ts`, `offline-capture.spec.ts` |
| O2 | B | Sync state appears only per play, at the bottom of the page. There is no overall count, and conflicts are easy to miss. | `RecentPlays.tsx` |
| O3 | B | A game already prepared on a device keeps its stored package. A roster completed later does not reach that device. | `restore-capture.ts` |
| O4 | C | Network state and sync state are shown in different places, and "Online" can be read as "synchronized". | `ConnectionStatus.tsx`, `LiveCaptureScreen.tsx` |

### Uncertainty and correctness

| ID | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| U1 | A | Every new play is saved in period 1, and the operator cannot change it. | `entry-fields.ts`, `newPlayContext` |
| U2 | A | When the situation cannot be calculated, for example after a touchdown, the form falls back to the roster of the team that started the game. The operator cannot override possession. | `ReadyGame.tsx`, `possession` |
| U3 | B | The optional target of an incomplete pass has no field for an unresolved number. | `PassEntry.tsx` |
| U4 | B | The closing summary lists uncertain plays but does not open them. | `ClosingSummary.tsx` |
| U5 | C | There is no score in the engine output. Scoring arrives with `ISSUE-048`. | `packages/domain/src/progression.ts` |

### Game preparation

| ID | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| P1 | B | There is no game list. `/` opens one fixed demonstration game. | `app.tsx`, `DEFAULT_GAME_ID` |
| P2 | B | Opening a game prepares it silently. Nothing confirms that the device is ready for offline use, as UC-01 requires. | `restore-capture.ts` |
| P3 | C | Roster entries have no playing position, so players cannot be suggested by role. | `packages/domain/src/game-setup.ts` |

## What to keep

- One screen for live capture, with local saving first.
- Domain validation through `validatePlayDraft`, and explicit unknown players.
- Independent completeness, review, and synchronization states.
- Focus management, error association, and shortcuts that are ignored while typing in a field.

## Priorities

1. Give the entry form a fixed place and keep it open (S1, S2, S3).
2. Replace selects and number fields with a player picker and an integrated keypad (T1, T2, T3).
3. Make the period and possession visible and correctable (U1, U2).
4. Reuse the quarterback and shorten corrections (S4, S6).
5. Summarize synchronization in the header (O2, O4).
