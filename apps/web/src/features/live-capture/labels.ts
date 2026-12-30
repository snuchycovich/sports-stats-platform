import type { Down } from "@stats/domain";

type Labels = {
  readonly liveCapture: string;
  readonly teams: string;
  readonly situation: string;
  readonly possession: string;
  readonly down: string;
  readonly ballOn: string;
  readonly downs: Readonly<Record<Down, "1st" | "2nd" | "3rd" | "4th">>;
  /** Distance of a goal-to-go series, as in "2nd & goal". */
  readonly goal: string;
  readonly midfield: string;
  /** A yard line named after the team whose half it is in, as in "Home 25". */
  readonly yardLine: (teamName: string, yardLine: number) => string;
  readonly provisionalStatus: string;
  readonly situationUnknown: string;
  readonly invalidPackage: string;
  readonly technicalDetails: string;
  readonly gameNotFound: string;
  readonly gameUnavailable: string;
  readonly gamePackage: string;
  readonly gameRevision: string;
  readonly ruleset: string;
  readonly statisticalPolicy: string;
  readonly retrySync: string;
};

/** Live Capture labels in English. */
export const labels: Labels = {
  liveCapture: "Live capture",
  teams: "Teams",
  situation: "Situation",
  possession: "Possession",
  down: "Down",
  ballOn: "Ball on",
  downs: { 1: "1st", 2: "2nd", 3: "3rd", 4: "4th" },
  goal: "goal",
  midfield: "Midfield",
  yardLine: (teamName, yardLine) => `${teamName} ${yardLine}`,
  provisionalStatus:
    "Provisional: results are calculated on this device and are not yet validated.",
  situationUnknown: "The situation cannot be calculated.",
  invalidPackage: "The game package could not be read.",
  technicalDetails: "Technical details",
  gameNotFound: "Game not found",
  gameUnavailable: "The game could not be loaded. Check the connection and try again.",
  gamePackage: "Game package",
  gameRevision: "Game revision",
  ruleset: "Ruleset",
  statisticalPolicy: "Statistical policy",
  retrySync: "Retry sync",
};

/** The sync state of a play, kept apart from its review state. */
export const syncLabels = {
  local: "Local",
  pending: "Pending",
  synced: "Synced",
  conflict: "Conflict",
} as const;

export const rushLabels = {
  rush: "Rush",
  carrier: "Ball carrier",
  noCarrier: "Select a player",
  jersey: "Unresolved jersey number",
  yards: "Rushing yards",
  kneelDown: "Kneel-down",
  save: "Save play",
  saveFailed: "Play could not be saved. Try again.",
  refreshFailed: "Play saved, but the latest situation and recent plays could not be loaded.",
  recentPlays: "Recent plays",
  carrierRequired: "Select a ball carrier or enter a jersey number.",
  yardsRequired: "Enter the rushing yards.",
  wholeNumber: "Enter a whole number.",
  jerseyRange: "Enter a jersey number of zero or greater.",
  yardsRange: (limit: number) => `Enter yards from ${-limit} to ${limit}.`,
  player: (jersey: number, name?: string) =>
    name === undefined ? `#${jersey}` : `#${jersey} ${name}`,
  playSummary: (kind: string, yards: number) => `${kind} · ${yards} yards`,
  rushSummary: (carrier: string, yards: number) => `Rush · ${carrier} · ${yards} yards`,
};

export const passLabels = {
  pass: "Pass",
  outcome: "Pass outcome",
  complete: "Complete",
  incomplete: "Incomplete",
  passer: "Passer",
  receiver: "Receiver",
  passerJersey: "Unresolved passer jersey number",
  receiverJersey: "Unresolved receiver jersey number",
  target: "Target (optional)",
  noPlayer: "Select a player",
  noTarget: "No target",
  yards: "Passing yards",
  spike: "Spike",
  passerRequired: "Select the passer.",
  receiverRequired: "Select the receiver.",
  yardsRequired: "Enter the passing yards.",
  completeSummary: (passer: string, receiver: string, yards: number) =>
    `Pass complete · ${passer} to ${receiver} · ${yards} yards`,
  incompleteSummary: (passer: string) => `Pass incomplete · ${passer}`,
  spikeSummary: "Spike",
};

export const statsLabels = {
  noPlays: "No plays recorded yet.",
  teamTotals: "Team totals",
  playerTotals: "Player totals",
  team: "Team",
  player: "Player",
  rushing: "Rushing",
  passing: "Passing",
  receiving: "Receiving",
  firstDowns: "First downs",
  totalOffense: "Total offense",
  teamLine: "Team",
  unresolvedPlayer: "Unresolved",
  unknownPlayer: "Unknown player",
  unresolvedFlag: "Unresolved player",
  issues: "Issues",
  playersOf: (teamName: string) => `${teamName} players`,
  unresolvedLine: (jersey?: number) =>
    jersey === undefined ? "Unresolved" : `Unresolved #${jersey}`,
  issueOnPlay: (playNumber: number, description: string) => `Play ${playNumber}: ${description}`,
  issueDescriptions: {
    unresolved_identity: "Unresolved player",
    missing_details: "Missing details",
    unsupported_consequence: "Unsupported consequence",
    inconsistent_consequence: "Does not match the observed situation",
  },
} as const;

export const reviewLabels = {
  review: "Review",
  reviewPlay: (playNumber: number) => `Review play ${playNumber}`,
  reason: "Correction reason",
  reasonRequired: "Enter the reason for the correction.",
  saveCorrection: "Save correction",
  playChanged:
    "This play changed since you opened it. Review its latest revision, then correct it again.",
  history: "Revision history",
  close: "Close review",
  revision: (revision: number, summary: string, reason?: string) =>
    reason === undefined
      ? `Revision ${revision} · ${summary}`
      : `Revision ${revision} · ${summary} · ${reason}`,
};

export const closingLabels = {
  endCapture: "End capture",
  summaryTitle: "Closing summary",
  closed: "Capture closed",
  uncertainPlays: (count: number) => `${count} uncertain ${count === 1 ? "play" : "plays"}`,
  affectedPlays: "Affected plays",
  byReason: "Uncertain plays by reason",
  play: (playNumber: number) => `Play ${playNumber}`,
  reasonCount: (reason: string, count: number) => `${reason}: ${count}`,
  confirm: "Confirm end of capture",
  cancel: "Cancel",
  closeFailed: "Capture could not be closed. It is still open.",
  summaryFailed: "The closing summary could not be loaded.",
  reasons: {
    ...statsLabels.issueDescriptions,
    sync_conflict: "Sync conflict",
    pending_delivery: "Pending delivery",
  },
} as const;

export const uncertaintyLabels = {
  list: "Uncertainty",
} as const;

export const keypadLabels = {
  deleteDigit: "Delete digit",
  changeSign: "Change sign",
  yards: "Yards",
  quickYards: (yards: number) => `${yards} yards`,
} as const;

export const situationBarLabels = {
  ball: (teamName: string) => `${teamName} ball`,
  period: (period: number) => `Q${period}`,
  teamScore: (teamName: string, points: number) => `${teamName} ${points}`,
  editSituation: "Edit situation",
  editPeriod: "Edit period",
} as const;

export const actionPadLabels = {
  plays: "Plays",
  rush: "Rush",
  complete: "Complete",
  incomplete: "Incomplete",
  more: "More",
  back: "Back",
} as const;

export const pickerLabels = {
  jerseyNumber: "Jersey number",
  players: "Players",
  player: (jersey: number, name?: string, position?: string) =>
    [`#${jersey}`, name, position].filter((part) => part !== undefined).join(" "),
  unresolved: (jersey: number) => `#${jersey} unresolved`,
  useUnresolved: (jersey: number) => `Use #${jersey}, unresolved`,
  allPlayers: "All players",
  roster: "Roster",
  searchPlayers: "Search players",
  onField: "On field",
} as const;

export const timelineLabels = {
  list: "Play timeline",
} as const;
