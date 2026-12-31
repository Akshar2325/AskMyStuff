import { useAccount } from "./queries";
import { useStoredChoice } from "./stored-choice";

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

/** The AI that writes the next answer. The choice stays in this browser. */
export function useChatModel() {
  const models = useAccount().data?.chat_models ?? [];
  const [chosen, choose] = useStoredChoice("askmystuff.model");
  return { models, model: models.find((id) => id === chosen) ?? models[0], choose };
}
