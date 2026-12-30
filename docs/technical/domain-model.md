# Domain Model

## Source facts and derived results

A `Play` records an observation. Player contributions assign roles within that observation. Score, game situation, and statistics are derived results. A play may contain several ordered segments—for example pass, interception, return, fumble, recovery, and another return—so one start/end position cannot represent every attribution.

```mermaid
classDiagram
    Game "1" --> "0..*" Play
    Game --> RuleSetVersion
    Game --> StatisticalPolicyVersion
    Play "1" *-- "1..*" PlaySegment
    Play "1" *-- "0..*" Penalty
    PlaySegment "1" *-- "0..*" PlayerContribution
```

The first implementation should model only the segment types required by the prototype, without claiming full-game coverage. Unknown players or values are explicit review states, not invented entities. Live Capture may save a minimal `PlayObservation`; Review Mode enriches that same observation and revision history rather than creating another record. The first payload version is already segmented; see [ADR-002](../adr/ADR-002-segmented-play-observation.md) for segment, yards, contribution, and score-derivation rules.

## Field position and yards

Ball position is recorded as people say it, from the point of view of the team in possession at the snap: `own` or `opponent` plus a yard line, or `midfield`. Yard lines are whole numbers from 1 to half the field length minus 1; the middle line is always `midfield`, never "own 50". The field length comes from the ruleset, so flag fields shorter than 100 yards use the same convention. The ruleset also sets the downs per series (`downsPerSeries`) and the yards to gain when a series starts (`seriesYards`); the prototype ruleset uses 4 and 10. Distance to gain must be at least 1 and cannot exceed the yards to the opponent's goal line.

Yards belong to segments and are whole numbers: a run or a complete pass requires them, an incomplete pass has none. Net play yards are derived. Until the situation engine bounds yards by ball position, a play accepts from −(field length − 1) to field length − 1 yards.

## Playing positions

A game roster entry may carry a playing position: `QB`, `RB`, `WR`, `TE`, or `OL`. It is optional for every entry, because some leagues only confirm the roster and positions on game day. A position only helps capture suggest players; it never changes attribution or statistics. Defensive and special teams positions come with their outcomes.

`suggestPlayers` orders the players offered for one slot of a play family—the ball carrier of a rush, or the passer or receiver of a pass, where the target of an incomplete pass counts as a receiver:

1. The players and unresolved jersey numbers that the same team used most recently in that slot, each once. Kneel-downs and spikes are not counted.
2. The other roster players whose position usually fills the slot—`RB` then `QB` for a ball carrier, `QB` for a passer, and `WR`, `TE`, then `RB` for a receiver—by position, then jersey number.

Without positions, the suggestions rely on recent use only.

## Ordered log and revisions

Each play has a stable ID, `gameId`, `orderKey`, current `revision`, `payloadVersion`, period and optional clock, observed context, play family, outcome, segments, penalties, contribution data, optional note, source, and author metadata. A participant may be represented temporarily by an observed jersey number without inventing a player identity. `orderKey` is independent of display number, clock, and UUID. References use stable IDs.

Three independent state dimensions prevent user-interface concerns from being confused with business review or delivery:

| Dimension | Values | Meaning |
| --- | --- | --- |
| `captureCompleteness` | `minimal`, `needs_details`, `complete` | Whether policy-required observation details are present |
| `reviewStatus` | `draft`, `needs_review`, `confirmed` | Whether a human has reviewed the observation |
| `syncStatus` | `local`, `pending`, `synced`, `conflict` | Local delivery state; not part of the authoritative domain payload |

The engine can calculate a provisional result from minimal observations and returns issues for unknown or contradictory facts. Saving the next play and closing field capture remain allowed; unresolved issues keep results provisional and may block statistical validation under the selected policy.

Game capture and statistical approval have separate lifecycles:

| Dimension | Values | Meaning |
| --- | --- | --- |
| `captureStatus` | `in_progress`, `closed` | Whether live field entry is still active |
| `resultStatus` | `provisional`, `validated` | Whether statistics have received the required approval |

Capture may close with unresolved plays. `UncertaintySummary` contains a unique `playCount`, affected play IDs, and counts by reason such as `missing_details`, `unresolved_identity`, `inconsistent_consequence`, `sync_conflict`, and `pending_delivery`. A play may have multiple reasons, so reason counts need not sum to `playCount`. Closing capture preserves pending commands and leaves Review Mode available.

A correction creates a revision rather than deleting history. The current ordered play versions form the calculation input; retained revisions explain who changed what, when, and why. Insertion or correction may invalidate the expected context of later plays. The engine must return explicit issues and require human resolution; recalculation must not rewrite a contradictory observation to fit the new state. After a contradiction, calculation continues from a complete observed context, because the officials' spot and down set the actual flow of the game.

A play's credits, including its first down, go to the team in its observed possession when one is recorded, otherwise to the calculated possession before the play. A play with neither is not credited and is reported as `missing_details`.

Materialized projections record `sourceGameRevision`, ruleset version, statistical-policy version, engine version, and computation time. They may be rebuilt and replaced only when their source revision is current.

`MexicanStatSheetProjection` is a team-centered read model derived from the canonical `GameProjection`. It contains offense, special teams, turnovers, penalties, scoring, first downs, defense, and compact play details. Its screen and PDF representations are outputs, never editable source state. A pre-game printable fallback sheet is a capture aid, not a calculated projection.

## Three independent versions

| Reference | Responsibility |
| --- | --- |
| Ruleset | Sport flow: downs, field, scoring, periods, conversions, and penalty consequences |
| Statistical policy | Attribution: passing, receiving, sacks, defensive credits, and penalty treatment |
| Engine version | Code that applies the selected rules and builds projections |

These references must not be collapsed. A ruleset contains data and, where necessary, versioned behavior; it is not assumed to be fully expressible as JSON. Historical games retain their selected versions. Old play payloads are read through versioned adapters or controlled migrations.

The first slice uses the versions defined in the [prototype football profile](prototype-football-profile.md).

## Core invariants

- Home and away teams are distinct, and every identified contributor belongs to the game roster and acting team.
- Ball positions, periods, downs, and available roles obey the selected ruleset; four downs is not a universal hard-coded rule.
- A `complete` and `confirmed` observation contains required contributions or explicitly permitted unknowns.
- Validated results require authorized reopening before a correction can replace the approved projection.
- Ordering, possession changes, and segment consequences are coherent or reported as unresolved issues.
- Player passing and receiving yards are attributed separately, but team offense does not double-count them.
- Penalty enforcement and statistical attribution are distinct; final ball position alone cannot determine every credited yard.
- Closing capture is always allowed after confirming the uncertainty summary; statistical validation follows the selected policy and may require all mandatory completeness, review, synchronization, and consistency issues to be resolved.

## Initial engine contract

The pure TypeScript engine, `calculateGame`, accepts the game setup (initial context and version references), the current plays, and a ruleset. It orders the plays by `orderKey` and returns the versions it applied, the situation before and after each play, player and team statistics, and issues. The statistical policy is referenced by version only: the prototype applies a single policy, so it is not passed as data. Scoring is not calculated yet; touchdowns and safeties are reported as `unsupported_consequence`. Time, identifiers, persistence, authorization, and external services are supplied outside the engine.

Reference games must be approved independently of the implementation. A test oracle generated only by the same algorithm cannot validate the algorithm.
