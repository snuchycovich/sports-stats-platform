import { calculateGame, createPlayObservation, selectCurrentPlays } from "@stats/domain";
import type {
  CreatePlayObservationResult,
  EngineOutput,
  GameSetup,
  PlayDraft,
  PlayRevision,
  Ruleset,
} from "@stats/domain";

type SaveResult =
  | { readonly ok: true }
  | Extract<CreatePlayObservationResult, { readonly ok: false }>
  | { readonly ok: false; readonly code: "write_failed" | "capture_closed" };

type CorrectionResult =
  | SaveResult
  | {
      readonly ok: false;
      readonly code: "play_not_found" | "reason_required" | "play_changed";
    };

/** A retained revision, with the reason of its correction. Local metadata, not part of the payload. */
export type RevisionEntry = PlayRevision & { readonly reason?: string };

/** The first revision of a new play; the fixed-width order key keeps append order as a string. */
export const newPlayRevision = (
  gameId: string,
  sequence: number,
  observation: PlayRevision["observation"],
): PlayRevision => ({
  playId: `${gameId}-play-${sequence}`,
  gameId,
  orderKey: String(sequence).padStart(16, "0"),
  revision: 1,
  payloadVersion: 1,
  captureCompleteness: "minimal",
  reviewStatus: "draft",
  observation,
});

/**
 * The next revision of a play; the recorded observed context carries over unless the correction
 * observes its own.
 */
export const correctedRevision = (
  play: PlayRevision,
  observation: PlayRevision["observation"],
): PlayRevision => {
  const observedContext = observation.observedContext ?? play.observation.observedContext;
  return {
    ...play,
    revision: play.revision + 1,
    observation: {
      ...observation,
      ...(observedContext === undefined ? {} : { observedContext }),
    },
  };
};

/** Capture operations for one game. See docs/github-issues/018-capture-service-port.md. */
export type CaptureService = {
  readonly savePlay: (draft: PlayDraft) => Promise<SaveResult>;
  readonly correctPlay: (
    playId: string,
    draft: PlayDraft,
    reason: string,
    expectedRevision?: number,
  ) => Promise<CorrectionResult>;
  readonly listPlays: () => Promise<readonly PlayRevision[]>;
  /** Every revision of one play, ordered by revision; empty for an unknown play. */
  readonly listRevisions: (playId: string) => Promise<readonly RevisionEntry[]>;
  readonly getProjection: () => Promise<EngineOutput>;
};

/** Keeps the revision history and current projection for the lifetime of this instance. */
export const createInMemoryCaptureService = (
  setup: GameSetup,
  ruleset: Ruleset,
): CaptureService => {
  const history: PlayRevision[] = [];
  const reasons = new Map<string, string>();
  const reasonKey = ({ playId, revision }: PlayRevision): string => `${playId}:${revision}`;
  let current: readonly PlayRevision[] = [];
  let projection = calculateGame({ setup, plays: current }, ruleset);
  const validation = { fieldLength: ruleset.fieldLength };

  const append = (play: PlayRevision): { readonly ok: true } => {
    history.push(play);
    current = selectCurrentPlays(history);
    projection = calculateGame({ setup, plays: current }, ruleset);
    return { ok: true };
  };

  return {
    savePlay: async (draft) => {
      const result = createPlayObservation(draft, validation);
      if (!result.ok) {
        return result;
      }

      return append(newPlayRevision(setup.gameId, history.length + 1, result.observation));
    },
    correctPlay: async (playId, draft, reason, expectedRevision) => {
      const trimmedReason = reason.trim();
      if (trimmedReason === "") {
        return { ok: false, code: "reason_required" };
      }
      const result = createPlayObservation(draft, validation);
      if (!result.ok) {
        return result;
      }

      const play = current.find((candidate) => candidate.playId === playId);
      if (play === undefined) {
        return { ok: false, code: "play_not_found" };
      }
      if (expectedRevision !== undefined && expectedRevision !== play.revision) {
        return { ok: false, code: "play_changed" };
      }

      const corrected = correctedRevision(play, result.observation);
      reasons.set(reasonKey(corrected), trimmedReason);
      return append(corrected);
    },
    listPlays: async () => current,
    listRevisions: async (playId) =>
      history
        .filter((revision) => revision.playId === playId)
        .sort((a, b) => a.revision - b.revision)
        .map((revision) => {
          const reason = reasons.get(reasonKey(revision));
          return reason === undefined ? revision : { ...revision, reason };
        }),
    getProjection: async () => projection,
  };
};
