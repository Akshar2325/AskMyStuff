/** Speech to text by the browser itself. Chrome, Edge and Safari have it, Firefox does not. */

import { type Language, LANGUAGES } from "@/i18n/languages";

const KEY = "askmystuff.voice";

export const VOICES = Object.values(LANGUAGES).map(({ speech, name }) => ({
  value: speech as string,
  label: name,
}));

/** The chosen language, or "" for the language of the website. */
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
    // Storage can be blocked. The language of the website is used then.
  }
}

/** The browser may know a better fit for the website's language: en-GB, or es-MX. */
export const voiceFor = (language: Language): string =>
  readVoice() ||
  navigator.languages.find((tag) => tag.split("-")[0] === language) ||
  LANGUAGES[language].speech;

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
