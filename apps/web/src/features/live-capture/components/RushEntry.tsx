import type { DraftIssue, PlayDraft, PlayerAttribution, RosterEntry } from "@stats/domain";
import { useEffect, useId, useRef, useState } from "react";
import type { CaptureService } from "../capture-service";
import { useEntrySubmit } from "../hooks/useEntrySubmit";
import { rushLabels } from "../labels";
import { actionClass, controlClass, fieldValidation } from "./field-validation";

type RushFields = {
  readonly carrier: string;
  readonly jersey: string;
  readonly yards: string;
  readonly kneelDown: boolean;
};

const emptyFields: RushFields = { carrier: "", jersey: "", yards: "", kneelDown: false };

const toDraft = (fields: RushFields): PlayDraft => {
  let ballCarrier: PlayerAttribution | undefined;
  if (fields.carrier !== "") {
    ballCarrier = { kind: "identified", playerId: fields.carrier };
  } else if (fields.jersey !== "") {
    ballCarrier = { kind: "unknown", observedJersey: Number(fields.jersey) };
  }
  return {
    family: "rush",
    period: 1,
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
  savePlay,
  onSaved,
}: {
  readonly id: string;
  readonly roster: readonly RosterEntry[];
  readonly fieldLength: number;
  readonly savePlay: CaptureService["savePlay"];
  /** Called after the play is saved; the parent closes the form, which discards its input. */
  readonly onSaved: () => void;
}) => {
  const [fields, setFields] = useState(emptyFields);
  const { issues, saving, saveFailed, submit } = useEntrySubmit(fieldLength, savePlay);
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
        void submit(toDraft(fields)).then((saved) => {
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
        <button type="submit" className={actionClass}>
          {rushLabels.save}
        </button>
      </fieldset>
      {saveFailed && (
        <p role="alert" className="text-error">
          {rushLabels.saveFailed}
        </p>
      )}
    </form>
  );
};
