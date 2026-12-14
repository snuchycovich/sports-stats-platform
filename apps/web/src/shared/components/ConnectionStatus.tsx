import { useSyncExternalStore } from "react";
import { labels } from "../i18n/labels";

const subscribe = (onChange: () => void): (() => void) => {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
};

const isOnline = (): boolean => navigator.onLine;

/** Whether the browser reports a network; it never describes synchronization. */
export const ConnectionStatus = () => {
  const online = useSyncExternalStore(subscribe, isOnline);
  return (
    <span
      aria-live="polite"
      className={online ? "text-sm" : "text-sm font-semibold text-provisional"}
    >
      {online ? labels.online : labels.offline}
    </span>
  );
};
