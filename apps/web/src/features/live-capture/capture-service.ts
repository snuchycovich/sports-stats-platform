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
  | Extract<CreatePlayObservationResult, { readonly ok: false }>;

type CorrectionResult =
  | SaveResult
  | { readonly ok: false; readonly code: "play_not_found" | "reason_required" };

/** A retained revision, with the reason of its correction. Local metadata, not part of the payload. */
type RevisionEntry = PlayRevision & { readonly reason?: string };

/** Capture operations for one game. See docs/github-issues/018-capture-service-port.md. */
export type CaptureService = {
  readonly savePlay: (draft: PlayDraft) => Promise<SaveResult>;
  readonly correctPlay: (
    playId: string,
    draft: PlayDraft,
    reason: string,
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

      const sequence = history.length + 1;
      return append({
        playId: `${setup.gameId}-play-${sequence}`,
        gameId: setup.gameId,
        // Fixed width keeps append order when order keys are compared as strings.
        orderKey: String(sequence).padStart(16, "0"),
        revision: 1,
        payloadVersion: 1,
        captureCompleteness: "minimal",
        reviewStatus: "draft",
        observation: result.observation,
      });
    },
    correctPlay: async (playId, draft, reason) => {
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

      const { observedContext } = play.observation;
      const corrected: PlayRevision = {
        ...play,
        revision: play.revision + 1,
        observation: {
          ...result.observation,
          ...(observedContext === undefined ? {} : { observedContext }),
        },
      };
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
