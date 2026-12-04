import { validatePlayDraft } from "@stats/domain";
import type { DraftIssue, PlayDraft } from "@stats/domain";
import { useState } from "react";
import type { CaptureService } from "../capture-service";

/**
 * Validates a draft with the ruleset's field length, then saves it through the port. Invalid
 * drafts are never sent. `submit` resolves to whether the play was saved.
 */
export const useEntrySubmit = (fieldLength: number, savePlay: CaptureService["savePlay"]) => {
  const [issues, setIssues] = useState<readonly DraftIssue[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const submit = async (draft: PlayDraft): Promise<boolean> => {
    if (saving) {
      return false;
    }
    const errors = validatePlayDraft(draft, { fieldLength });
    setIssues(errors);
    setSaveFailed(false);
    if (errors.length > 0) {
      return false;
    }
    setSaving(true);
    try {
      const result = await savePlay(draft);
      if (!result.ok) {
        setIssues(result.issues);
      }
      return result.ok;
    } catch {
      setSaveFailed(true);
      return false;
    } finally {
      setSaving(false);
    }
  };

  return { issues, saving, saveFailed, submit };
};
