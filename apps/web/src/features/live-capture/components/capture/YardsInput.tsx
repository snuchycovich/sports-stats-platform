import type { KeyboardEvent } from "react";
import { Button } from "../../../../shared/components/Button";
import { Input } from "../../../../shared/components/Input";
import { keypadLabels } from "../../labels";
import { Keypad, appendDigit, changeSign, deleteDigit } from "./Keypad";

const QUICK_YARDS = [10, 15, 20, 25] as const;

/** The key's new value, or `undefined` for a key that does not edit yards. */
const editByKey = (value: string, key: string): string | undefined => {
  if (/^\d$/.test(key)) {
    return appendDigit(value, key);
  }
  if (key === "-") {
    return changeSign(value);
  }
  if (key === "Backspace") {
    return deleteDigit(value);
  }
  return undefined;
};

/**
 * Yards as text: a loss starts with "-". Quick values replace the current value and keep a loss.
 * The field takes keys without opening the device keyboard; Enter submits.
 */
export const YardsInput = ({
  value,
  onChange,
  onSubmit,
  disabled = false,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSubmit?: () => void;
  readonly disabled?: boolean;
}) => {
  const handleKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (disabled || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      onSubmit?.();
      return;
    }
    const next = editByKey(value, event.key);
    if (next !== undefined) {
      event.preventDefault();
      onChange(next);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <Input
        label={keypadLabels.yards}
        value={value}
        readOnly
        inputMode="none"
        disabled={disabled}
        onKeyDown={handleKey}
      />
      <div className="grid grid-cols-4 gap-2">
        {QUICK_YARDS.map((yards) => (
          <Button
            key={yards}
            aria-label={keypadLabels.quickYards(yards)}
            disabled={disabled}
            onClick={() => onChange(value.startsWith("-") ? `-${yards}` : String(yards))}
          >
            {yards}
          </Button>
        ))}
      </div>
      <Keypad value={value} onChange={onChange} allowSign disabled={disabled} />
    </div>
  );
};
