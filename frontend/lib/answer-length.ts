import { useStoredChoice } from "./stored-choice";

/** The names the API uses, from the shortest to the longest. */
export const LENGTHS = ["short", "normal", "detailed"] as const;
export type AnswerLength = (typeof LENGTHS)[number];

/** How long the next answers should be. The choice stays in this browser. */
export function useAnswerLength() {
  const [chosen, choose] = useStoredChoice("askmystuff.length");
  return { length: LENGTHS.find((length) => length === chosen) ?? "normal", choose };
}
