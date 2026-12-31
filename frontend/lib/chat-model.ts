import { useSyncExternalStore } from "react";
import { useAccount } from "./queries";

const KEY = "askmystuff.model";
const WORDS: Record<string, string> = { deepseek: "DeepSeek", gpt: "GPT", oss: "OSS" };

/** deepseek-v4.1-flash is DeepSeek V4.1 Flash, from MegaSeek.dev. */
export function describeModel(id: string) {
  const words = id.split("/").at(-1)!.split("-");
  const name = words.map((word) => WORDS[word] ?? word[0].toUpperCase() + word.slice(1)).join(" ");
  const provider = id.startsWith("gemini")
    ? "Google"
    : id.startsWith("deepseek")
      ? "MegaSeek.dev"
      : "Groq";
  return { name, short: name.split(" ")[0], provider };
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

function choose(model: string) {
  try {
    localStorage.setItem(KEY, model);
  } catch {
    // Storage can be blocked. Then the default stays.
  }
  // The browser tells only the other tabs.
  window.dispatchEvent(new Event("storage"));
}

/** The AI that writes the next answer. The choice stays in this browser. */
export function useChatModel() {
  const models = useAccount().data?.chat_models ?? [];
  const chosen = useSyncExternalStore(subscribe, read, () => null);
  return { models, model: models.find((id) => id === chosen) ?? models[0], choose };
}
