import { Sun } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { labels } from "../i18n/labels";
import { Button } from "./Button";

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
    <Button icon={Sun} pressed={mode === "high"} onClick={toggle}>
      {labels.highContrast}
    </Button>
  );
};
