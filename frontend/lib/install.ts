import { useSyncExternalStore } from "react";

type InstallPrompt = Event & { prompt: () => Promise<{ outcome: "accepted" | "dismissed" }> };
declare global {
  interface Window {
    installPrompt?: InstallPrompt | null;
  }
}

/** "installed" inside the app, "ready" when the browser can install it now, else "manual". */
export type InstallState = "installed" | "ready" | "manual";

function subscribe(notify: () => void) {
  const installed = () => {
    window.installPrompt = null;
    notify();
  };
  window.addEventListener("installchange", notify);
  window.addEventListener("appinstalled", installed);
  return () => {
    window.removeEventListener("installchange", notify);
    window.removeEventListener("appinstalled", installed);
  };
}

const read = (): InstallState =>
  window.matchMedia("(display-mode: standalone)").matches
    ? "installed"
    : window.installPrompt
      ? "ready"
      : "manual";

export const useInstallState = () => useSyncExternalStore(subscribe, read, () => "manual" as const);

export async function install() {
  const prompt = window.installPrompt;
  if (!prompt) return;
  // A prompt can be used only once.
  window.installPrompt = null;
  await prompt.prompt();
  window.dispatchEvent(new Event("installchange"));
}
