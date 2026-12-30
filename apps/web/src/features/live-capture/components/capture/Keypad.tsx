import { Delete, Diff } from "lucide-react";
import { Button } from "../../../../shared/components/Button";
import { IconButton } from "../../../../shared/components/IconButton";
import { keypadLabels } from "../../labels";

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"] as const;

/** The value with one more digit. */
export const appendDigit = (value: string, digit: string): string => `${value}${digit}`;

/** The value without its last digit; a lone minus sign goes with it. */
export const deleteDigit = (value: string): string => {
  const next = value.slice(0, -1);
  return next === "-" ? "" : next;
};

/** The value with the opposite sign. */
export const changeSign = (value: string): string =>
  value.startsWith("-") ? value.slice(1) : `-${value}`;

/**
 * Digits, delete, and an optional sign key, shared by yards and jersey numbers. Every key is a
 * native button, so touch and keyboard enter the same values.
 */
export const Keypad = ({
  value,
  onChange,
  allowSign = false,
  disabled = false,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly allowSign?: boolean;
  readonly disabled?: boolean;
}) => (
  <div className="grid grid-cols-3 gap-2">
    {DIGITS.slice(0, 9).map((digit) => (
      <Button
        key={digit}
        size="large"
        disabled={disabled}
        onClick={() => onChange(appendDigit(value, digit))}
      >
        {digit}
      </Button>
    ))}
    {allowSign ? (
      <IconButton
        icon={Diff}
        label={keypadLabels.changeSign}
        disabled={disabled}
        onClick={() => onChange(changeSign(value))}
      />
    ) : (
      <span />
    )}
    <Button size="large" disabled={disabled} onClick={() => onChange(appendDigit(value, "0"))}>
      0
    </Button>
    <IconButton
      icon={Delete}
      label={keypadLabels.deleteDigit}
      disabled={disabled}
      onClick={() => onChange(deleteDigit(value))}
    />
  </div>
);
