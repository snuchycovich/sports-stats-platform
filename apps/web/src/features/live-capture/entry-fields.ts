import type { PlayDraft, PlayObservation, PlayerAttribution } from "@stats/domain";

/** The context a draft carries over from the observation it corrects. */
export type DraftContext = Pick<PlayDraft, "period" | "clockSeconds" | "note">;

export const newPlayContext: DraftContext = { period: 1 };

export const contextOf = (observation: PlayObservation): DraftContext => ({
  period: observation.period,
  ...(observation.clockSeconds === undefined ? {} : { clockSeconds: observation.clockSeconds }),
  ...(observation.note === undefined ? {} : { note: observation.note }),
});

/** The form values of an attribution: a roster player ID, or an unresolved jersey number. */
export const attributionFields = (
  attribution: PlayerAttribution | undefined,
): { readonly id: string; readonly jersey: string } => {
  if (attribution === undefined) {
    return { id: "", jersey: "" };
  }
  if (attribution.kind === "identified") {
    return { id: attribution.playerId, jersey: "" };
  }
  return {
    id: "",
    jersey: attribution.observedJersey === undefined ? "" : String(attribution.observedJersey),
  };
};
