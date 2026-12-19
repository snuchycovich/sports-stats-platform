import type {
  DraftIssue,
  PlayDraft,
  PlayObservation,
  PlayerAttribution,
  RosterEntry,
} from "@stats/domain";
import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { attributionFields, newPlayContext } from "../entry-fields";
import type { DraftContext } from "../entry-fields";
import { useEntrySubmit } from "../hooks/useEntrySubmit";
import { reviewLabels, rushLabels } from "../labels";
import { actionClass, controlClass, fieldValidation } from "./field-validation";

type RushFields = {
  readonly carrier: string;
  readonly jersey: string;
  readonly yards: string;
  readonly kneelDown: boolean;
};

const emptyFields: RushFields = { carrier: "", jersey: "", yards: "", kneelDown: false };

/** The form values of a saved rush, so a review starts from its current revision. */
export const rushFieldsOf = (
  observation: Extract<PlayObservation, { family: "rush" }>,
): RushFields => {
  const [rush] = observation.segments;
  const carrier = attributionFields(rush.ballCarrier);
  return {
    carrier: carrier.id,
    jersey: carrier.jersey,
    yards: String(rush.yards),
    kneelDown: observation.marker === "kneelDown",
  };
};

const toDraft = (fields: RushFields, context: DraftContext): PlayDraft => {
  let ballCarrier: PlayerAttribution | undefined;
  if (fields.carrier !== "") {
    ballCarrier = { kind: "identified", playerId: fields.carrier };
  } else if (fields.jersey !== "") {
    ballCarrier = { kind: "unknown", observedJersey: Number(fields.jersey) };
  }
  return {
    family: "rush",
    ...context,
    ...(ballCarrier === undefined ? {} : { ballCarrier }),
    ...(fields.yards === "" ? {} : { yards: Number(fields.yards) }),
    ...(fields.kneelDown ? { kneelDown: true } : {}),
  };
};

const issueMessage = ({ field, code }: DraftIssue, fieldLength: number): string => {
  if (field === "ballCarrier") {
    return rushLabels.carrierRequired;
  }
  if (code === "not_integer") {
    return rushLabels.wholeNumber;
  }
  if (field === "yards") {
    return code === "required" ? rushLabels.yardsRequired : rushLabels.yardsRange(fieldLength - 1);
  }
  return rushLabels.jerseyRange;
};

/** The rush form; it takes focus when it opens. */
export const RushEntry = ({
  id,
  roster,
  fieldLength,
  save,
  onSaved,
  initial = emptyFields,
  context = newPlayContext,
  submitLabel = rushLabels.save,
  blocked = false,
  onAttempt,
  extra,
}: {
  readonly id: string;
  readonly roster: readonly RosterEntry[];
  readonly fieldLength: number;
  readonly save: (draft: PlayDraft) => Promise<{
    readonly ok: boolean;
    readonly issues?: readonly DraftIssue[];
  }>;
  /** Called after the play is saved; the parent closes the form, which discards its input. */
  readonly onSaved: () => void;
  readonly initial?: RushFields;
  readonly context?: DraftContext;
  readonly submitLabel?: string;
  /** A parent-owned rule that stops a valid draft from being saved, such as a missing reason. */
  readonly blocked?: boolean;
  readonly onAttempt?: () => void;
  /** Extra form content shown before the save button. */
  readonly extra?: ReactNode;
}) => {
  const [fields, setFields] = useState(initial);
  const { issues, saving, saveFailed, playChanged, submit } = useEntrySubmit(fieldLength, save);
  const carrierRef = useRef<HTMLSelectElement>(null);
  const fieldId = useId();

  useEffect(() => {
    carrierRef.current?.focus();
  }, []);

  const validation = (field: DraftIssue["field"]) =>
    fieldValidation(issues, field, fieldId, (issue) => issueMessage(issue, fieldLength));
  const carrierError = validation("ballCarrier");
  const jerseyError = validation("ballCarrier.observedJersey");
  const yardsError = validation("yards");

  return (
    <form
      id={id}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onAttempt?.();
        void submit(toDraft(fields, context), blocked).then((saved) => {
          if (saved) {
            onSaved();
          }
        });
      }}
    >
      <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${fieldId}-carrier`}>{rushLabels.carrier}</label>
          <select
            id={`${fieldId}-carrier`}
            ref={carrierRef}
            className={controlClass}
            value={fields.carrier}
            {...carrierError.attributes}
            onChange={(event) => setFields({ ...fields, carrier: event.target.value, jersey: "" })}
          >
            <option value="">{rushLabels.noCarrier}</option>
            {roster.map((player) => (
              <option key={player.playerId} value={player.playerId}>
                {rushLabels.player(player.jerseyNumber, player.displayName)}
              </option>
            ))}
          </select>
          {carrierError.error}
        </div>
        <div>
          <label htmlFor={`${fieldId}-jersey`}>{rushLabels.jersey}</label>
          <input
            id={`${fieldId}-jersey`}
            type="number"
            inputMode="numeric"
            className={controlClass}
            value={fields.jersey}
            {...jerseyError.attributes}
            onChange={(event) => setFields({ ...fields, jersey: event.target.value, carrier: "" })}
          />
          {jerseyError.error}
        </div>
        <div>
          <label htmlFor={`${fieldId}-yards`}>{rushLabels.yards}</label>
          <input
            id={`${fieldId}-yards`}
            type="number"
            step="any"
            className={controlClass}
            value={fields.yards}
            {...yardsError.attributes}
            onChange={(event) => setFields({ ...fields, yards: event.target.value })}
          />
          {yardsError.error}
        </div>
        <label className="flex min-h-touch items-center gap-2 sm:self-end">
          <input
            type="checkbox"
            checked={fields.kneelDown}
            onChange={(event) => setFields({ ...fields, kneelDown: event.target.checked })}
          />
          {rushLabels.kneelDown}
        </label>
        {extra}
        <button type="submit" className={actionClass}>
          {submitLabel}
        </button>
      </fieldset>
      {saveFailed && (
        <p role="alert" className="text-error">
          {rushLabels.saveFailed}
        </p>
      )}
      {playChanged && (
        <p role="alert" className="text-error">
          {reviewLabels.playChanged}
        </p>
      )}
    </form>
  );
};
