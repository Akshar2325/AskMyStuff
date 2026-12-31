"use client";

import { useSyncExternalStore } from "react";
import { BAR, KEY } from "./theme-script";

export type ThemeChoice = "light" | "dark" | "system";
function readChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Storage can be blocked. The device setting still works.
  }
  return "system";
}

const systemTheme = () => window.matchMedia("(prefers-color-scheme: dark)");

function apply() {
  const choice = readChoice();
  const theme = choice === "system" ? (systemTheme().matches ? "dark" : "light") : choice;
  document.documentElement.dataset.theme = theme;
  document
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute("content", BAR[theme]));
  window.dispatchEvent(new Event("themechange"));
}

/** Pass the button that was pressed to open the new theme from there. */
export function setTheme(choice: ThemeChoice, from?: Element) {
  const change = () => {
    try {
      if (choice === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, choice);
      apply();
    } catch {
      if (choice !== "system") document.documentElement.dataset.theme = choice;
      window.dispatchEvent(new Event("themechange"));
    }
  };
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (calm || !document.startViewTransition) return change();
  if (from) {
    const box = from.getBoundingClientRect();
    const { style } = document.documentElement;
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    // Just far enough to reach the farthest corner, so the circle is seen moving to the end.
    const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    style.setProperty("--reveal-x", `${x}px`);
    style.setProperty("--reveal-y", `${y}px`);
    style.setProperty("--reveal-reach", `${reach}px`);
  }
  document.startViewTransition(change);
}

function subscribe(notify: () => void) {
  const media = systemTheme();
  // A page that React draws by itself, such as a shared chat that is off, never ran the head script.
  if (!document.documentElement.dataset.theme) apply();
  media.addEventListener("change", apply);
  window.addEventListener("storage", apply); // changed in another tab
  window.addEventListener("themechange", notify);
  return () => {
    media.removeEventListener("change", apply);
    window.removeEventListener("storage", apply);
    window.removeEventListener("themechange", notify);
  };
}

export const useThemeChoice = () => useSyncExternalStore(subscribe, readChoice, () => "system");
export const useTheme = () =>
  useSyncExternalStore<"light" | "dark">(
    subscribe,
    () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light"),
    () => "light",
  );
