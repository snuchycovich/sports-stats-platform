import { validatePlayDraft } from "@stats/domain";
import type {
  DraftField,
  DraftIssue,
  PlayDraft,
  PlayerAttribution,
  RosterEntry,
} from "@stats/domain";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { CaptureService } from "../capture-service";
import { rushLabels } from "../labels";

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

const controlClass = "block min-h-touch w-full rounded border border-gray-400 bg-white px-2";
const actionClass = "min-h-touch min-w-touch rounded border border-gray-500 px-4 font-semibold";

export const RushEntry = ({
  roster,
  fieldLength,
  savePlay,
}: {
  readonly roster: readonly RosterEntry[];
  readonly fieldLength: number;
  readonly savePlay: CaptureService["savePlay"];
}) => {
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState(emptyFields);
  const [issues, setIssues] = useState<readonly DraftIssue[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const carrierRef = useRef<HTMLSelectElement>(null);
  const formId = useId();

  const openRush = useCallback(() => {
    setOpen(true);
    carrierRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.key.toLowerCase() !== "r"
      ) {
        return;
      }
      if (
        event.target instanceof Element &&
        event.target.closest(
          "input, textarea, select, [contenteditable]:not([contenteditable=false])",
        )
      ) {
        return;
      }
      event.preventDefault();
      openRush();
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [openRush]);

  useEffect(() => {
    if (open) {
      carrierRef.current?.focus();
    }
  }, [open]);

  const submit = async (): Promise<void> => {
    if (saving) {
      return;
    }
    const draft = toDraft(fields);
    const errors = validatePlayDraft(draft, { fieldLength });
    setIssues(errors);
    setSaveFailed(false);
    if (errors.length > 0) {
      return;
    }
    setSaving(true);
    try {
      const result = await savePlay(draft);
      if (result.ok) {
        setFields(emptyFields);
      } else {
        setIssues(result.issues);
      }
    } catch {
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const validation = (field: DraftField) => {
    const issue = issues.find((entry) => entry.field === field);
    const id = `${formId}-${field}-error`;
    return issue === undefined
      ? {}
      : {
          attributes: { "aria-invalid": true, "aria-describedby": id },
          error: (
            <p id={id} role="alert" className="text-error">
              {issueMessage(issue, fieldLength)}
            </p>
          ),
        };
  };

  const carrierError = validation("ballCarrier");
  const jerseyError = validation("ballCarrier.observedJersey");
  const yardsError = validation("yards");

  return (
    <>
      <button
        type="button"
        className={actionClass}
        aria-expanded={open}
        aria-controls={open ? formId : undefined}
        aria-keyshortcuts="R"
        onClick={openRush}
      >
        {rushLabels.rush}
      </button>
      {open && (
        <form
          id={formId}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${formId}-carrier`}>{rushLabels.carrier}</label>
              <select
                id={`${formId}-carrier`}
                ref={carrierRef}
                className={controlClass}
                value={fields.carrier}
                {...carrierError.attributes}
                onChange={(event) =>
                  setFields({ ...fields, carrier: event.target.value, jersey: "" })
                }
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
              <label htmlFor={`${formId}-jersey`}>{rushLabels.jersey}</label>
              <input
                id={`${formId}-jersey`}
                type="number"
                inputMode="numeric"
                className={controlClass}
                value={fields.jersey}
                {...jerseyError.attributes}
                onChange={(event) =>
                  setFields({ ...fields, jersey: event.target.value, carrier: "" })
                }
              />
              {jerseyError.error}
            </div>
            <div>
              <label htmlFor={`${formId}-yards`}>{rushLabels.yards}</label>
              <input
                id={`${formId}-yards`}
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
      )}
    </>
  );
};
