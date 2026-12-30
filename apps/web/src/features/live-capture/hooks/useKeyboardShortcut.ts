import { useEffect } from "react";

const editableFields = "input, textarea, select, [contenteditable]:not([contenteditable=false])";
// A dialog covers the page, so the page's shortcuts must not act behind it.
const ignoredAreas = `${editableFields}, [role=dialog], [role=alertdialog]`;

/** Runs `onTrigger` when the plain `key` is pressed outside editable fields and dialogs. */
export const useKeyboardShortcut = (key: string, onTrigger: () => void): void => {
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.key.toLowerCase() !== key
      ) {
        return;
      }
      if (event.target instanceof Element && event.target.closest(ignoredAreas)) {
        return;
      }
      event.preventDefault();
      onTrigger();
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [key, onTrigger]);
};
