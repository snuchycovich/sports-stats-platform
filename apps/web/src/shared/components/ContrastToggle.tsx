import { Sun } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { labels } from "../i18n/labels";

type ContrastMode = "standard" | "high";

const CONTRAST_KEY = "statika-contrast";

/** The operator's choice on this device or, until one is made, the system preference. */
const initialMode = (): ContrastMode => {
  const chosen = localStorage.getItem(CONTRAST_KEY);
  if (chosen === "standard" || chosen === "high") {
    return chosen;
  }
  // jsdom has no `matchMedia`.
  const prefersMore =
    "matchMedia" in window && window.matchMedia("(prefers-contrast: more)").matches;
  return prefersMore ? "high" : "standard";
};

/** Switches the whole page to the high-contrast tokens of `styles.css`, for outdoor use. */
export const ContrastToggle = () => {
  const [mode, setMode] = useState(initialMode);

  // A layout effect runs before the browser paints, so the standard colors never flash.
  useLayoutEffect(() => {
    document.documentElement.dataset["contrast"] = mode;
  }, [mode]);

  const toggle = () => {
    const next = mode === "high" ? "standard" : "high";
    localStorage.setItem(CONTRAST_KEY, next);
    setMode(next);
  };

  return (
    <button
      type="button"
      aria-pressed={mode === "high"}
      className="inline-flex min-h-touch min-w-touch items-center gap-2 rounded-control border border-control bg-surface px-3 font-semibold text-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-action aria-pressed:border-action aria-pressed:bg-action aria-pressed:text-on-action"
      onClick={toggle}
    >
      <Sun aria-hidden="true" className="size-5 shrink-0" />
      {labels.highContrast}
    </button>
  );
};
