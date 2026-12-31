import { useSyncExternalStore } from "react";

const KEY = "askmystuff.name";

/** The name of the person signed in on this browser, so pages can show it before the API answers. */
export function rememberName(name: string | null) {
  try {
    if (name) localStorage.setItem(KEY, name);
    else localStorage.removeItem(KEY);
  } catch {
    // Storage can be blocked. The name then shows once the API answers.
  }
}

function read() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function subscribe(changed: () => void) {
  window.addEventListener("storage", changed);
  return () => window.removeEventListener("storage", changed);
}

export const useKnownName = () => useSyncExternalStore(subscribe, read, () => null);
