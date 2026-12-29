# Target Capture Flows

- **Date:** 29 December 2026
- **Issue:** #92 (`ISSUE-069`)
- **Status:** Proposed, with [mockups](mockups/index.html). Review by the project owner is pending; the tester session is postponed until tackle capture is complete.
- **Related:** [Capture UX audit](capture-audit.md), [Field capture](../field-capture.md), [Use cases](../use-cases.md)

## Decisions

Decided by the project owner on 29 December 2026:

1. **Orientation.** Phone capture is designed for portrait, tablet capture for landscape.
2. **Missing roster.** A league or tournament game may start without a complete roster. The operator sees a warning, because reliable statistics require completing it.
3. **Jersey numbers.** Normally a player keeps one number all season, and statistics follow the player. Some lower leagues have limited jerseys, so different players may wear the same number; the match sheet then says who wore it in that game.
4. **First phase.** Milestone 6 captures rushes, complete passes, and incomplete passes. Kneel-downs and spikes, which already exist, stay available under More.
5. **Shortcuts.** Frequent plays have direct buttons and keyboard shortcuts so that the operator can enter them quickly.

Requested by the project owner in the initial brief:

6. Nothing is displayed between the header and the entry form, and no other block may move the form.
7. Statistics and the full play list open in dialogs that are quick to open and close.
8. The current play is summarized before it is saved.

## Users and preparation

| | Club representative | League or tournament representative |
| --- | --- | --- |
| Visibility | Private | Public or private, chosen by the league |
| Own teams | One team with its roster | Every team, created before or separately from the rosters |
| Opponents | Name only is enough | Teams of the competition |
| Roster entry | Manual or CSV | Manual or CSV, team by team |
| Incomplete roster | Warning for the club's own team; none for the opponent | Warning on the game and before capture |

These screens are designed here and built in milestone 13 (`ISSUE-037` to `ISSUE-040`). Until then, capture uses demonstration games. Excel import and roster recognition from a photo are later options, not part of these flows.

## Flow 1 — Prepare a game

```mermaid
flowchart LR
    A[Game list] --> B[Create or edit game]
    B --> C{Rosters complete?}
    C -- Yes --> D[Prepare device]
    C -- No --> W[Warning: complete now or later]
    W --> D
    D --> E[Ready offline]
    E --> F[Start capture]
```

**Game list.** Each game shows its teams, date, time, venue, roster state, and device state: not prepared, ready offline, in progress, or closed.

| Action | Rule |
| --- | --- |
| Edit | Available until capture starts. Rosters stay editable afterwards. |
| Delete | Only when no play is recorded; otherwise the game can be archived. |
| Prepare device | Downloads the game package and confirms that it is stored. |
| Start capture | Highlighted when kickoff is near. Outside that window, it asks for confirmation instead of being disabled, because games move and device clocks can be wrong. |

**Incomplete roster.** The warning names the team and the consequence: "Hawks has no roster. Plays will be recorded by jersey number, and player statistics will stay incomplete until the roster is added." It offers **Complete roster** and **Continue**. Continuing never requires inventing players.

### Jersey numbers and rosters

Statistics always belong to a player, never to a number. The number is how the operator recognizes the player during the game.

| | Numbers fixed for the season | Numbers assigned per game |
| --- | --- | --- |
| When | Normal case, and the default | Leagues with limited or shared jerseys |
| Season roster | Each player has one number | Numbers are optional and may be shared |
| Match sheet | Repeats the season numbers; nothing to enter again | Lists who wears each number that day |
| Capture | The number identifies the player at once | At once when the sheet is confirmed; otherwise by number only |
| After the game | Nothing to do | Assign the remaining numbers from the match sheet |

- **One pass or two.** When the match sheet is known before the game, capture is complete in one pass. When it arrives later, the operator records numbers first and assigns them to players afterwards.
- **An exception in a fixed-number season**, such as a torn jersey, is changed on the match sheet of that game only. The season roster stays the same.
- **An unconfirmed match sheet never identifies players** when numbers are assigned per game. Otherwise, statistics could silently go to the player who usually wears that number.
- **An unknown number** is saved as an unresolved player with that observed number. It is not turned into a placeholder player, because season statistics would then mix different people.
- **Assigning numbers afterwards** proposes matches such as "#22 → A. Mora, 9 plays". The reviewer confirms each number and can treat one play separately. Every affected play receives a new revision. Nothing is matched silently.

## Flow 2 — Capture a play

### Screen zones

Zones keep the same place for the whole game. Content changes inside a zone; zones never move.

| Zone | Content |
| --- | --- |
| Header | Teams, score when supported, period, possession, down and distance, ball position, sync summary, provisional state |
| Plays | Rush, Complete, Incomplete, More |
| Players | Slots for the selected play, suggested players, All players |
| Yards | Quick values and one keypad with +/− and correction, for yards and jersey numbers |
| Summary | The current play in words, the message area, and Save |
| Footer | Latest play with Correct; Plays, Statistics, Game information, and End capture |

Tablet landscape:

```text
+--------------------------------------------------------------+
| Lobos - Halcones   Q2   Lobos ball  2nd & 7  HAL 38   sync 2 |
+-------------------------------------+------------------------+
| Rush | Complete | Incomplete | More |  10 |  15 |  20 |  25  |
+-------------------------------------+------------------------+
| [Passer #7]  [Receiver ...]         |   1  |   2  |   3      |
| #81 Soto WR | #84 Vega WR | #11 ... |   4  |   5  |   6      |
| #88 Pena TE | #22 Mora RB | ...     |   7  |   8  |   9      |
| All players                         |  +/- |   0  |  del     |
+-------------------------------------+------------------------+
| Complete: #7 Rivas to #81 Soto, +12                 [ Save ] |
+--------------------------------------------------------------+
| Latest: Rush #22, +3 [Correct]      Plays  Statistics  Game  |
+--------------------------------------------------------------+
```

Phone portrait:

```text
+---------------------------+
| LOB - HAL   Q2     sync 2 |
| LOB  2nd & 7  HAL 38      |
+---------------------------+
| Rush | Comp | Inc  | More |
+---------------------------+
| #7 Rivas | Receiver | Yds |
+---------------------------+
| Players, or quick yards   |
+---------------------------+
|    1    |    2    |   3   |
|    4    |    5    |   6   |
|    7    |    8    |   9   |
|   +/-   |    0    |  del  |
+---------------------------+
| Complete #7 to #81 [Save] |
+---------------------------+
| Latest [Correct]          |
|        Plays  Stats  Game |
+---------------------------+
```

On a phone, suggested players and quick yard values share one zone of fixed size above the keypad, which never moves. The zone follows the next missing value, and the operator can tap any slot to return to it. This is not a page change. A tablet held in portrait uses the phone layout. A phone in landscape is not a designed layout.

### Steps for each play

| Play | Steps | Touches with a suggested player |
| --- | --- | ---: |
| Rush | Rush → carrier → yards → Save | 4–5 |
| Complete | Complete → receiver → yards → Save | 4–5 |
| Incomplete | Incomplete → Save; target optional | 2–3 |

The range covers one-digit and two-digit gains. A loss adds one touch for +/−. The passer is not counted because the last passer of that team is preselected; the first pass of each team adds one.

### Rules

- **After saving**, the form stays open and empty, the header shows the new situation, and the latest play appears in the footer.
- **Changing the play** keeps the values that still apply. Complete to Incomplete keeps the passer, moves the receiver to the target, and drops the yards.
- **Suggested players** are ordered by recent use in that role, then by position when the roster has it: running backs and quarterback for a rush; receivers, tight ends, and running backs for a pass.
- **The keypad follows the selected slot.** Digits enter a jersey number while a player slot is selected, and yards otherwise; a label or the highlighted slot shows which. Frequent entry therefore never opens the device keyboard.
- **A jersey number** filters the suggested players. Two digits that match the roster select the player and move on; one digit needs a tap on the player or `Enter`. A number that is not on the roster offers "Use #33, unresolved".
- **All players** opens the full roster with a search by name, for the rare case where the number was not seen.
- **Yards** are positive by default. A quick value replaces the current one. An incomplete pass shows the yards zone as inactive, without moving it.
- **Missing values** are named in the message area next to Save. Messages never push another zone.
- **More** shows Kneel-down and Spike in the plays zone, with a way back. It does not open a dialog.
- **Future plays** are not shown as inactive buttons. Interception and sack take their direct buttons when milestone 9 supports them, and touchdown when milestone 8 does.
- **Period** opens from the header and applies to the following plays until it is changed.
- **Situation** opens from the header to correct possession, down, distance, and ball position together, prefilled with the calculated values. It is saved as the observed context of the next play. The engine already continues from a complete observed context, so capture can resume after a touchdown, a kick, or a missed play; a partial context would not be enough. A difference from the calculated situation stays visible as an issue.
- **Remote changes** may update the header and the footer during entry, but never the values being entered.

### Keyboard

The proposed map uses the English labels of the interface. A key pressed in a text field is always text, except Enter and Escape.

| Key | Action |
| --- | --- |
| `R` | Rush |
| `C` | Complete |
| `I` | Incomplete |
| Digits, then `Enter` | Jersey number, then move to the next value |
| `-` then digits | Loss of yards |
| `Enter` | Save, when every required value is present |
| `Escape` | Close the dialog, or clear the current play when no dialog is open |
| `L` | Correct the latest play |
| `H` | Play list |
| `T` | Statistics |

A 12-yard rush by #22 is `R` `22` `Enter` `12` `Enter`. `C` replaces the current `P` shortcut for passes.

## Flow 3 — Correct the latest play

1. Press **Correct** in the footer.
2. The play opens in a dialog with the same plays, players, and yards controls, already filled in.
3. Change the value, choose a reason, and save.

Reasons are one-touch choices: wrong play, wrong player, wrong yards, detail added, or other with a text. A reason remains mandatory, as UC-03 requires. The play being entered behind the dialog is kept.

If the correction contradicts later plays, they are marked in the play list and counted in the footer. They are never changed automatically.

## Flow 4 — Review plays

- **Tablet and phone:** the Plays dialog lists the newest play first, with filters for All, To complete, and Conflicts. Selecting a play opens its correction in the same dialog.
- **Desktop:** a two-pane review page shows the list on the left and the selected play with its revisions on the right. The keyboard moves between plays.

Each play shows three separate states: completeness, review, and synchronization. Each state has a text or an icon, not only a color.

## Flow 5 — Close capture

1. **End capture** is reached from the footer, under Game, away from the frequent controls.
2. The summary shows the number of uncertain plays and the reasons. Each reason opens the matching plays.
3. If numbers are unresolved because a roster is incomplete, the summary offers to complete it.
4. The operator confirms. Results stay provisional, pending plays are still sent, and review remains available.

Uncertain plays never prevent closing.

## Flow 6 — Follow synchronization

The header shows one summary, using the most important state:

| State | Text | Action |
| --- | --- | --- |
| All acknowledged | Synced | None |
| Waiting | *n* to send | Retry, from the details |
| Offline | Offline, *n* saved on this device | None; sending resumes automatically |
| Conflict | *n* to resolve | Opens the play list filtered on conflicts |

A conflicting play shows the server version next to the version on this device. The operator keeps one of them, and nothing is overwritten before that choice.

"Synced" is used only after the server has acknowledged every play. Being offline is not presented as an error.

## Dialogs

- Statistics, Plays, Correct, and Game information open over the capture screen and leave the entered values untouched.
- They close with a visible button, `Escape`, or a tap outside. A correction with unsaved changes asks before closing.
- Focus moves into the dialog and returns to the control that opened it.
- One dialog is open at a time. Opening a play from the list replaces the list content and offers a way back.

## Effects on the backlog

| Need | Where |
| --- | --- |
| Optional playing position on a game roster entry | `ISSUE-099`, before `ISSUE-071` |
| Period control | `ISSUE-071` and `ISSUE-072`; full transitions stay in `ISSUE-065` |
| Situation correction | `ISSUE-100`: the engine supports it, but `PlayDraft` does not carry an observed context yet |
| Integrated keypad, player picker, latest play, dialogs | `ISSUE-070` to `ISSUE-072` |
| Web app manifest | `ISSUE-101`, so that the redesigned screen can be tried in full height |
| Season numbers, match sheet, and the setting for numbers assigned per game | `ISSUE-039` and `ISSUE-040` |
| Refresh the roster of a prepared game without losing its plays | `ISSUE-102` |
| Assign numbers to players after capture | `ISSUE-103` |
| Game list with preparation state | Design in this issue, build in `ISSUE-040` |

[Field capture](../field-capture.md) follows this design: the persistent screen keeps the latest play, and the full history opens in a dialog.

## Mockups

[`mockups/index.html`](mockups/index.html) is a standalone clickable page with fictional teams and players. It shows structure and behavior, not the visual identity, and its calculations are simplified. Open it in a browser; on a phone or tablet it fills the screen.

| Flow | Tablet landscape | Phone portrait | Desktop |
| --- | --- | --- | --- |
| 1. Prepare a game | — | [Games](mockups/games-phone.png), [new game](mockups/new-game-phone.png), [roster warning](mockups/roster-warning-phone.png) | [Games](mockups/games-desktop.png), [roster warning](mockups/roster-warning-desktop.png) |
| 2. Capture a play | [Capture](mockups/capture-tablet.png), [situation](mockups/situation-tablet.png), [statistics](mockups/stats-tablet.png) | [Capture](mockups/capture-phone.png) | — |
| 3. Correct the latest play | [Correct](mockups/correct-tablet.png) | [Correct](mockups/correct-phone.png) | — |
| 4. Review plays | [Plays](mockups/plays-tablet.png) | [Plays](mockups/plays-phone.png) | [Review](mockups/review-desktop.png) |
| 5. Close capture | [Closing summary](mockups/close-tablet.png) | [Closing summary](mockups/close-phone.png) | — |
| 6. Follow synchronization | [Conflict](mockups/sync-conflict-tablet.png) | [Offline](mockups/sync-offline-phone.png) | — |

An automated run of the ten-play script on 29 December 2026 saved every play correctly in both layouts, with 2 to 6 touches per play and a median of 4. The capture zones kept the same position throughout. This checks the design's touch count, not its speed or clarity with a person.

## Test session

Postponed by the project owner on 29 December 2026: testers join once every tackle rule can be captured (`ISSUE-073`, now in milestone 12). Until then, the project owner runs the script alone in the mockup with **Run the ten-play test**, which counts touches and time, and again on a tablet at the end of `ISSUE-072`.

One or two testers, on a tablet in landscape and a phone in portrait, outdoors if possible.

1. Explain the goal in one minute, without showing how to enter a play.
2. Read ten plays aloud at game pace: four rushes, including one loss, three complete passes, two incomplete passes, and one play by a number that is not on the roster.
3. Announce that the latest play was wrong, and ask for its correction.
4. Ask for the statistics of one player, then for the next play.

This script avoids touchdowns, kicks, and turnovers. Extend it when testers join, because capture will support them by then.

| Record | Target |
| --- | --- |
| Touches for a common play | 5 or fewer |
| Plays saved correctly without help | 9 of 10 |
| Page changes during capture | 0 |
| Hesitations, wrong presses, and unreadable elements | Listed with their screen |

These targets are starting points, not measured standards.

### Findings

| Date | Tester and device | Finding | Decision |
| --- | --- | --- | --- |
| | | | |

## Questions for testers

1. Which quick yard values save the most time? The proposal is 10, 15, 20, and 25, because smaller gains already take one touch on the keypad.
2. Is the latest play enough on the main screen, or are the last three needed?
3. Is the preselected passer noticed when the quarterback changes?
4. Do the summary and the Save button sit where the operator looks?
