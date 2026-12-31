import { useSyncExternalStore } from "react";

function subscribe(changed: () => void) {
  window.addEventListener("storage", changed);
  return () => window.removeEventListener("storage", changed);
}

/** A choice that stays in this browser. Null until one is made. */
export function useStoredChoice(key: string) {
  const chosen = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  const choose = (value: string) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Storage can be blocked. Then the default stays.
    }
    // The browser tells only the other tabs.
    window.dispatchEvent(new Event("storage"));
  };
  return [chosen, choose] as const;
}
