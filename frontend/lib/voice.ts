/** Speech to text by the browser itself. Chrome, Edge and Safari have it, Firefox does not. */

const KEY = "askmystuff.voice";

export const VOICES = [
  { value: "", label: "Same as my browser" },
  { value: "en-IN", label: "English" },
  { value: "hi-IN", label: "हिन्दी" },
  { value: "gu-IN", label: "ગુજરાતી" },
];

export function readVoice(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveVoice(value: string) {
  try {
    localStorage.setItem(KEY, value);
  } catch {
    // Storage can be blocked. The browser's own language is used then.
  }
}

type Heard = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
export type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: Heard) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

export function newRecognition(): Recognition | null {
  if (typeof window === "undefined") return null;
  const source = window as unknown as Record<string, (new () => Recognition) | undefined>;
  const Maker = source.SpeechRecognition ?? source.webkitSpeechRecognition;
  return Maker ? new Maker() : null;
}

/** Everything heard so far, as one line. */
export const heardText = ({ results }: Heard) =>
  Array.from(results, (result) => result[0].transcript.trim())
    .filter(Boolean)
    .join(" ");
