import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { buttonBase } from "./control-styles";

export type IconButtonProps = Omit<
  ComponentProps<"button">,
  "aria-label" | "children" | "className" | "title"
> & {
  readonly icon: LucideIcon;
  /** The accessible name, also shown as a tooltip to mouse users. */
  readonly label: string;
};

/** An icon without text, only for the universal gestures listed in ADR-009. */
export const IconButton = ({ icon: Icon, label, type = "button", ...native }: IconButtonProps) => (
  <button
    {...native}
    type={type}
    aria-label={label}
    title={label}
    className={`${buttonBase} min-h-touch border-control bg-surface text-ink`}
  >
    <Icon aria-hidden="true" className="size-5 shrink-0" />
  </button>
);
