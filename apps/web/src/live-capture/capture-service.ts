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

type CorrectionResult = SaveResult | { readonly ok: false; readonly code: "play_not_found" };

/** Capture operations for one game. See docs/github-issues/018-capture-service-port.md. */
export type CaptureService = {
  readonly savePlay: (draft: PlayDraft) => Promise<SaveResult>;
  readonly correctPlay: (playId: string, draft: PlayDraft) => Promise<CorrectionResult>;
  readonly listPlays: () => Promise<readonly PlayRevision[]>;
  readonly getProjection: () => Promise<EngineOutput>;
};

/** Keeps the revision history and current projection for the lifetime of this instance. */
export const createInMemoryCaptureService = (
  setup: GameSetup,
  ruleset: Ruleset,
): CaptureService => {
  const history: PlayRevision[] = [];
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
    correctPlay: async (playId, draft) => {
      const result = createPlayObservation(draft, validation);
      if (!result.ok) {
        return result;
      }

      const play = current.find((candidate) => candidate.playId === playId);
      if (play === undefined) {
        return { ok: false, code: "play_not_found" };
      }

      return append({
        ...play,
        revision: play.revision + 1,
        observation: result.observation,
      });
    },
    listPlays: async () => current,
    getProjection: async () => projection,
  };
};
