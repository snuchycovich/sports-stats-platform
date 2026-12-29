import { OctagonAlert } from "lucide-react";
import { useId } from "react";
import type { ComponentProps } from "react";
import { focusRing } from "./control-styles";

type InputProps = Omit<
  ComponentProps<"input">,
  "aria-describedby" | "aria-invalid" | "className" | "id"
> & {
  readonly label: string;
  readonly hint?: string | undefined;
  /** The message of an invalid value; without it, the input is valid. */
  readonly error?: string | undefined;
};

/** A text field with its visible label, and its hint and error linked to it. */
export const Input = ({ label, hint, error, ...native }: InputProps) => {
  const id = useId();
  const hintId = hint === undefined ? undefined : `${id}-hint`;
  const errorId = error === undefined ? undefined : `${id}-error`;
  const descriptionIds = [hintId, errorId].filter((part) => part !== undefined).join(" ");

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <input
        {...native}
        id={id}
        aria-invalid={error !== undefined}
        aria-describedby={descriptionIds === "" ? undefined : descriptionIds}
        className={`min-h-touch w-full rounded-control border border-control bg-surface px-3 text-base text-ink aria-invalid:border-2 aria-invalid:border-error disabled:border-dashed disabled:text-muted ${focusRing}`}
      />
      {hint !== undefined && (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p
          id={errorId}
          role="alert"
          className="flex items-center gap-1.5 text-sm font-semibold text-error"
        >
          <OctagonAlert aria-hidden="true" className="size-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
};
