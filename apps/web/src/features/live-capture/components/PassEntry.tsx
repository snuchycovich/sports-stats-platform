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
import { passLabels, reviewLabels, rushLabels } from "../labels";
import { actionClass, controlClass, fieldValidation } from "./field-validation";

type PassFields = {
  readonly outcome: "complete" | "incomplete";
  readonly passer: string;
  readonly passerJersey: string;
  readonly receiver: string;
  readonly receiverJersey: string;
  readonly target: string;
  readonly yards: string;
  readonly spike: boolean;
};

const emptyFields: PassFields = {
  outcome: "complete",
  passer: "",
  passerJersey: "",
  receiver: "",
  receiverJersey: "",
  target: "",
  yards: "",
  spike: false,
};

/** A roster player, else an unresolved jersey number, else nobody. */
const attributionOf = (playerId: string, jersey = ""): PlayerAttribution | undefined => {
  if (playerId !== "") {
    return { kind: "identified", playerId };
  }
  return jersey === "" ? undefined : { kind: "unknown", observedJersey: Number(jersey) };
};

/** The form values of a saved pass, so a review starts from its current revision. */
export const passFieldsOf = (
  observation: Extract<PlayObservation, { family: "pass" }>,
): PassFields => {
  if (observation.outcome === "complete") {
    const [reception] = observation.segments;
    const passer = attributionFields(reception.passer);
    const receiver = attributionFields(reception.receiver);
    return {
      ...emptyFields,
      outcome: "complete",
      passer: passer.id,
      passerJersey: passer.jersey,
      receiver: receiver.id,
      receiverJersey: receiver.jersey,
      yards: String(reception.yards),
    };
  }
  const [incompletion] = observation.segments;
  const passer = attributionFields(incompletion.passer);
  return {
    ...emptyFields,
    outcome: "incomplete",
    passer: passer.id,
    passerJersey: passer.jersey,
    target: attributionFields(incompletion.target).id,
    spike: observation.marker === "spike",
  };
};

/** Only the values that apply to the selected outcome reach the draft. */
const toDraft = (fields: PassFields, context: DraftContext): PlayDraft => {
  const passer = attributionOf(fields.passer, fields.passerJersey);
  const withPasser = passer === undefined ? {} : { passer };
  if (fields.outcome === "complete") {
    const receiver = attributionOf(fields.receiver, fields.receiverJersey);
    return {
      family: "pass",
      ...context,
      outcome: "complete",
      ...withPasser,
      ...(receiver === undefined ? {} : { receiver }),
      ...(fields.yards === "" ? {} : { yards: Number(fields.yards) }),
    };
  }
  const target = fields.spike ? undefined : attributionOf(fields.target);
  return {
    family: "pass",
    ...context,
    outcome: "incomplete",
    ...(fields.spike ? { spike: true } : {}),
    ...withPasser,
    ...(target === undefined ? {} : { target }),
  };
};

const issueMessage = ({ field, code }: DraftIssue, fieldLength: number): string => {
  if (field === "passer") {
    return passLabels.passerRequired;
  }
  if (field === "receiver") {
    return passLabels.receiverRequired;
  }
  if (field === "passer.observedJersey" || field === "receiver.observedJersey") {
    return code === "not_integer" ? rushLabels.wholeNumber : rushLabels.jerseyRange;
  }
  if (code === "not_integer") {
    return rushLabels.wholeNumber;
  }
  return code === "required" ? passLabels.yardsRequired : rushLabels.yardsRange(fieldLength - 1);
};

const PlayerOptions = ({ roster }: { readonly roster: readonly RosterEntry[] }) =>
  roster.map((player) => (
    <option key={player.playerId} value={player.playerId}>
      {rushLabels.player(player.jerseyNumber, player.displayName)}
    </option>
  ));

const JerseyField = ({
  id,
  label,
  value,
  attributes,
  error,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly attributes?: ReturnType<typeof fieldValidation>["attributes"];
  readonly error?: ReturnType<typeof fieldValidation>["error"];
  readonly onChange: (value: string) => void;
}) => (
  <>
    <label htmlFor={id}>{label}</label>
    <input
      id={id}
      type="number"
      inputMode="numeric"
      className={controlClass}
      value={value}
      {...attributes}
      onChange={(event) => onChange(event.target.value)}
    />
    {error}
  </>
);

/** The pass form; it takes focus when it opens and shows the fields of the selected outcome. */
export const PassEntry = ({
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
  readonly initial?: PassFields;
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
  const passerRef = useRef<HTMLSelectElement>(null);
  const fieldId = useId();

  useEffect(() => {
    passerRef.current?.focus();
  }, []);

  const validation = (field: DraftIssue["field"]) =>
    fieldValidation(issues, field, fieldId, (issue) => issueMessage(issue, fieldLength));
  const passerError = validation("passer");
  const passerJerseyError = validation("passer.observedJersey");
  const receiverError = validation("receiver");
  const receiverJerseyError = validation("receiver.observedJersey");
  const yardsError = validation("yards");
  const complete = fields.outcome === "complete";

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
        <fieldset className="flex flex-wrap gap-4 sm:col-span-2">
          <legend>{passLabels.outcome}</legend>
          {(["complete", "incomplete"] as const).map((outcome) => (
            <label key={outcome} className="flex min-h-touch items-center gap-2">
              <input
                type="radio"
                name={`${fieldId}-outcome`}
                checked={fields.outcome === outcome}
                onChange={() => setFields({ ...fields, outcome })}
              />
              {passLabels[outcome]}
            </label>
          ))}
        </fieldset>
        <div>
          <label htmlFor={`${fieldId}-passer`}>{passLabels.passer}</label>
          <select
            id={`${fieldId}-passer`}
            ref={passerRef}
            className={controlClass}
            value={fields.passer}
            {...passerError.attributes}
            onChange={(event) =>
              setFields({ ...fields, passer: event.target.value, passerJersey: "" })
            }
          >
            <option value="">{passLabels.noPlayer}</option>
            <PlayerOptions roster={roster} />
          </select>
          {passerError.error}
          <JerseyField
            id={`${fieldId}-passer-jersey`}
            label={passLabels.passerJersey}
            value={fields.passerJersey}
            attributes={passerJerseyError.attributes}
            error={passerJerseyError.error}
            onChange={(passerJersey) => setFields({ ...fields, passerJersey, passer: "" })}
          />
        </div>
        {complete && (
          <>
            <div>
              <label htmlFor={`${fieldId}-receiver`}>{passLabels.receiver}</label>
              <select
                id={`${fieldId}-receiver`}
                className={controlClass}
                value={fields.receiver}
                {...receiverError.attributes}
                onChange={(event) =>
                  setFields({ ...fields, receiver: event.target.value, receiverJersey: "" })
                }
              >
                <option value="">{passLabels.noPlayer}</option>
                <PlayerOptions roster={roster} />
              </select>
              {receiverError.error}
              <JerseyField
                id={`${fieldId}-receiver-jersey`}
                label={passLabels.receiverJersey}
                value={fields.receiverJersey}
                attributes={receiverJerseyError.attributes}
                error={receiverJerseyError.error}
                onChange={(receiverJersey) =>
                  setFields({ ...fields, receiverJersey, receiver: "" })
                }
              />
            </div>
            <div>
              <label htmlFor={`${fieldId}-yards`}>{passLabels.yards}</label>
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
          </>
        )}
        {!complete && !fields.spike && (
          <div>
            <label htmlFor={`${fieldId}-target`}>{passLabels.target}</label>
            <select
              id={`${fieldId}-target`}
              className={controlClass}
              value={fields.target}
              onChange={(event) => setFields({ ...fields, target: event.target.value })}
            >
              <option value="">{passLabels.noTarget}</option>
              <PlayerOptions roster={roster} />
            </select>
          </div>
        )}
        {!complete && (
          <label className="flex min-h-touch items-center gap-2">
            <input
              type="checkbox"
              checked={fields.spike}
              onChange={(event) => setFields({ ...fields, spike: event.target.checked })}
            />
            {passLabels.spike}
          </label>
        )}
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
