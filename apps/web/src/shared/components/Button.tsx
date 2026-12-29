import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { buttonBase } from "./control-styles";

const variantClasses = {
  default: "border-control bg-surface text-ink",
  primary: "border-ink bg-ink text-on-ink",
  danger: "border-error bg-surface text-error",
} as const;

/** `large` is for the most frequent capture controls. */
const sizeClasses = {
  default: "min-h-touch",
  large: "min-h-touch-lg",
} as const;

const pressedClasses =
  "aria-pressed:border-action aria-pressed:bg-action aria-pressed:text-on-action";

type ButtonProps = Omit<ComponentProps<"button">, "aria-pressed" | "className"> & {
  readonly variant?: keyof typeof variantClasses;
  readonly size?: keyof typeof sizeClasses;
  readonly icon?: LucideIcon;
  /** Set it, even to `false`, only when the button can be selected. */
  readonly pressed?: boolean;
};

/** A button named by its visible text; see ADR-009 for when an icon accompanies it. */
export const Button = ({
  variant = "default",
  size = "default",
  icon: Icon,
  pressed,
  type = "button",
  children,
  ...native
}: ButtonProps) => (
  <button
    {...native}
    type={type}
    aria-pressed={pressed}
    className={`${buttonBase} gap-2 px-4 text-base font-bold ${sizeClasses[size]} ${variantClasses[variant]} ${pressedClasses}`}
  >
    {Icon !== undefined && <Icon aria-hidden="true" className="size-5 shrink-0" />}
    {children}
  </button>
);
