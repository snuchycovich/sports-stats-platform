import { useEffect } from "react";

const editableFields = "input, textarea, select, [contenteditable]:not([contenteditable=false])";

/** Runs `onTrigger` when the plain `key` is pressed outside editable fields. */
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
      if (event.target instanceof Element && event.target.closest(editableFields)) {
        return;
      }
      event.preventDefault();
      onTrigger();
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [key, onTrigger]);
};
