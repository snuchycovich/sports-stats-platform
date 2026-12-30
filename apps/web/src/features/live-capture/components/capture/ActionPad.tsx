import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../../../shared/components/Button";
import { useKeyboardShortcut } from "../../hooks/useKeyboardShortcut";
import { actionPadLabels, passLabels, rushLabels } from "../../labels";

/** A play the operator can start from the pad. See docs/ux/capture-flows.md, "Rules". */
export type PlayChoice = "rush" | "complete" | "incomplete" | "kneelDown" | "spike";

type Option = { readonly choice: PlayChoice; readonly label: string; readonly key?: string };

const frequent: readonly Option[] = [
  { choice: "rush", label: actionPadLabels.rush, key: "R" },
  { choice: "complete", label: actionPadLabels.complete, key: "C" },
  { choice: "incomplete", label: actionPadLabels.incomplete, key: "I" },
];

const markers: readonly Option[] = [
  { choice: "kneelDown", label: rushLabels.kneelDown },
  { choice: "spike", label: passLabels.spike },
];

/**
 * The plays zone: frequent plays with R, C, and I shortcuts, and More, which shows the markers
 * in the same zone with a way back.
 */
export const ActionPad = ({
  selected,
  onSelect,
}: {
  readonly selected?: PlayChoice;
  readonly onSelect: (choice: PlayChoice) => void;
}) => {
  const [showMore, setShowMore] = useState(false);
  const firstMarkerRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  // Focus moves only after More or Back, never on the first render.
  const moveFocus = useRef(false);

  useEffect(() => {
    if (moveFocus.current) {
      moveFocus.current = false;
      (showMore ? firstMarkerRef : moreRef).current?.focus();
    }
  }, [showMore]);

  const toggleMore = (next: boolean) => {
    moveFocus.current = true;
    setShowMore(next);
  };

  // A shortcut selects a frequent play, so the pad shows them again for the choice to be seen.
  const selectFrequent = useCallback(
    (choice: PlayChoice) => {
      if (showMore) {
        moveFocus.current = true;
        setShowMore(false);
      }
      onSelect(choice);
    },
    [onSelect, showMore],
  );

  useKeyboardShortcut(
    "r",
    useCallback(() => selectFrequent("rush"), [selectFrequent]),
  );
  useKeyboardShortcut(
    "c",
    useCallback(() => selectFrequent("complete"), [selectFrequent]),
  );
  useKeyboardShortcut(
    "i",
    useCallback(() => selectFrequent("incomplete"), [selectFrequent]),
  );

  const optionButton = ({ choice, label, key }: Option, index: number) => (
    <Button
      key={choice}
      ref={showMore && index === 0 ? firstMarkerRef : undefined}
      size="large"
      pressed={selected === choice}
      aria-keyshortcuts={key}
      onClick={() => onSelect(choice)}
    >
      {label}
    </Button>
  );

  return (
    <div
      role="group"
      aria-label={actionPadLabels.plays}
      className="grid grid-cols-2 gap-2 sm:grid-cols-4"
    >
      {showMore ? (
        <>
          {markers.map(optionButton)}
          <Button size="large" onClick={() => toggleMore(false)}>
            {actionPadLabels.back}
          </Button>
        </>
      ) : (
        <>
          {frequent.map(optionButton)}
          <Button ref={moreRef} size="large" onClick={() => toggleMore(true)}>
            {actionPadLabels.more}
          </Button>
        </>
      )}
    </div>
  );
};
