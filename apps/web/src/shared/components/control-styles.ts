/** The keyboard focus ring shared by every control. */
export const focusRing =
  "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-action";

/**
 * What every button has in common. A press moves it down at once, without a transition, and a
 * disabled button is dashed so that it does not depend on color alone.
 */
export const buttonBase = `inline-flex min-w-touch cursor-pointer items-center justify-center rounded-control border active:translate-y-px disabled:cursor-not-allowed disabled:border-dashed disabled:border-control disabled:bg-surface disabled:text-muted disabled:active:translate-y-0 ${focusRing}`;
