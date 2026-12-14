import type { RosterEntry } from "@stats/domain";
import { useCallback, useRef, useState } from "react";
import type { CaptureService } from "../capture-service";
import { useKeyboardShortcut } from "../hooks/useKeyboardShortcut";
import { passLabels, rushLabels } from "../labels";
import { actionClass } from "./field-validation";
import { PassEntry } from "./PassEntry";
import { RushEntry } from "./RushEntry";

const RUSH_FORM_ID = "rush-entry";
const PASS_FORM_ID = "pass-entry";

/** The play actions and the form of the selected one, always on the Live Capture screen. */
export const PlayEntry = ({
  roster,
  fieldLength,
  savePlay,
  onOpen,
}: {
  readonly roster: readonly RosterEntry[];
  readonly fieldLength: number;
  readonly savePlay: CaptureService["savePlay"];
  /** Called when a play form opens, so other forms on the screen can close. */
  readonly onOpen?: () => void;
}) => {
  const [entry, setEntry] = useState<"rush" | "pass">();
  const rushButton = useRef<HTMLButtonElement>(null);
  const passButton = useRef<HTMLButtonElement>(null);
  const openRush = useCallback(() => {
    setEntry("rush");
    onOpen?.();
  }, [onOpen]);
  const openPass = useCallback(() => {
    setEntry("pass");
    onOpen?.();
  }, [onOpen]);
  const closeEntry = useCallback(() => {
    (entry === "pass" ? passButton : rushButton).current?.focus();
    setEntry(undefined);
  }, [entry]);
  useKeyboardShortcut("r", openRush);
  useKeyboardShortcut("p", openPass);

  return (
    <>
      <div className="flex flex-wrap gap-3">
        <button
          ref={rushButton}
          type="button"
          className={actionClass}
          aria-expanded={entry === "rush"}
          aria-controls={entry === "rush" ? RUSH_FORM_ID : undefined}
          aria-keyshortcuts="R"
          onClick={openRush}
        >
          {rushLabels.rush}
        </button>
        <button
          ref={passButton}
          type="button"
          className={actionClass}
          aria-expanded={entry === "pass"}
          aria-controls={entry === "pass" ? PASS_FORM_ID : undefined}
          aria-keyshortcuts="P"
          onClick={openPass}
        >
          {passLabels.pass}
        </button>
      </div>
      {entry === "rush" && (
        <RushEntry
          id={RUSH_FORM_ID}
          roster={roster}
          fieldLength={fieldLength}
          save={savePlay}
          onSaved={closeEntry}
        />
      )}
      {entry === "pass" && (
        <PassEntry
          id={PASS_FORM_ID}
          roster={roster}
          fieldLength={fieldLength}
          save={savePlay}
          onSaved={closeEntry}
        />
      )}
    </>
  );
};
