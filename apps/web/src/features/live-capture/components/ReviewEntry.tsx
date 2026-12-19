import type { EngineOutput, GameSetup, PlayDraft, PlayRevision, RosterEntry } from "@stats/domain";
import { useEffect, useId, useState } from "react";
import type { CaptureService } from "../capture-service";
import { contextOf } from "../entry-fields";
import { playSide } from "../format-stats";
import { reviewLabels } from "../labels";
import { actionClass, controlClass } from "./field-validation";
import { PassEntry, passFieldsOf } from "./PassEntry";
import { describePlay } from "./RecentPlays";
import { RushEntry, rushFieldsOf } from "./RushEntry";

type Revisions = Awaited<ReturnType<CaptureService["listRevisions"]>>;

/** Edits the current revision of a saved play and lists every revision it has had. */
export const ReviewEntry = ({
  setup,
  output,
  play,
  playNumber,
  roster,
  fieldLength,
  correctPlay,
  listRevisions,
  onClose,
}: {
  readonly setup: GameSetup;
  readonly output: EngineOutput;
  readonly play: PlayRevision;
  readonly playNumber: number;
  readonly roster: readonly RosterEntry[];
  readonly fieldLength: number;
  readonly correctPlay: CaptureService["correctPlay"];
  readonly listRevisions: CaptureService["listRevisions"];
  readonly onClose: () => void;
}) => {
  const [reason, setReason] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [history, setHistory] = useState<Revisions>([]);
  const fieldId = useId();
  const { observation } = play;

  useEffect(() => {
    let current = true;
    void listRevisions(play.playId)
      .then((revisions) => {
        if (current) {
          setHistory(revisions);
        }
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [listRevisions, play.playId, play.revision]);

  const reasonBlank = reason.trim() === "";
  const reasonInvalid = attempted && reasonBlank;
  const reasonErrorId = `${fieldId}-reason-error`;
  const entryProps = {
    id: `${fieldId}-form`,
    roster,
    fieldLength,
    save: (draft: PlayDraft) => correctPlay(play.playId, draft, reason, play.revision),
    onSaved: () => {
      setReason("");
      setAttempted(false);
    },
    context: contextOf(observation),
    submitLabel: reviewLabels.saveCorrection,
    blocked: reasonBlank,
    onAttempt: () => setAttempted(true),
    extra: (
      <div>
        <label htmlFor={`${fieldId}-reason`}>{reviewLabels.reason}</label>
        <input
          id={`${fieldId}-reason`}
          type="text"
          className={controlClass}
          value={reason}
          aria-invalid={reasonInvalid || undefined}
          aria-describedby={reasonInvalid ? reasonErrorId : undefined}
          onChange={(event) => setReason(event.target.value)}
        />
        {reasonInvalid && (
          <p id={reasonErrorId} role="alert" className="text-error">
            {reviewLabels.reasonRequired}
          </p>
        )}
      </div>
    ),
  };
  const side = playSide(play, output);

  return (
    <section aria-label={reviewLabels.reviewPlay(playNumber)} className="space-y-3">
      <h2 className="text-xl font-semibold">{reviewLabels.reviewPlay(playNumber)}</h2>
      {observation.family === "rush" ? (
        <RushEntry {...entryProps} initial={rushFieldsOf(observation)} />
      ) : (
        <PassEntry {...entryProps} initial={passFieldsOf(observation)} />
      )}
      <ul aria-label={reviewLabels.history} className="space-y-1">
        {history.map((entry) => (
          <li key={entry.revision}>
            {reviewLabels.revision(
              entry.revision,
              describePlay(setup, side, entry.observation),
              entry.reason,
            )}
          </li>
        ))}
      </ul>
      <button type="button" className={actionClass} onClick={onClose}>
        {reviewLabels.close}
      </button>
    </section>
  );
};
