import { validatePlayDraft } from "@stats/domain";
import type { DraftIssue, PlayDraft } from "@stats/domain";
import { useState } from "react";

/** What a save or correction returns; draft issues are shown on their fields. */
type SaveOutcome = {
  readonly ok: boolean;
  readonly issues?: readonly DraftIssue[];
  readonly code?: string;
};

/**
 * Validates a draft with the ruleset's field length, then saves it through the port. Invalid or
 * blocked drafts are never sent. `submit` resolves to whether the play was saved.
 */
export const useEntrySubmit = (
  fieldLength: number,
  save: (draft: PlayDraft) => Promise<SaveOutcome>,
) => {
  const [issues, setIssues] = useState<readonly DraftIssue[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [playChanged, setPlayChanged] = useState(false);

  const submit = async (draft: PlayDraft, blocked = false): Promise<boolean> => {
    if (saving) {
      return false;
    }
    const errors = validatePlayDraft(draft, { fieldLength });
    setIssues(errors);
    setSaveFailed(false);
    setPlayChanged(false);
    if (errors.length > 0 || blocked) {
      return false;
    }
    setSaving(true);
    try {
      const result = await save(draft);
      if (!result.ok) {
        if (result.code === "play_changed") {
          setPlayChanged(true);
        } else if (result.issues === undefined) {
          setSaveFailed(true);
        } else {
          setIssues(result.issues);
        }
      }
      return result.ok;
    } catch {
      setSaveFailed(true);
      return false;
    } finally {
      setSaving(false);
    }
  };

  return { issues, saving, saveFailed, playChanged, submit };
};
