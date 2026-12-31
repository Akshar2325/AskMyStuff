import {
  createTranslator,
  type Messages,
  type NamespaceKeys,
  type NestedKeyOf,
  type useTranslations,
} from "next-intl";
import type { Language } from "./languages";

/** The words of a language. A file that is still empty shows English. */
export async function messagesOf(language: Language) {
  const english = (await import("../messages/en.json")).default;
  const words: Partial<typeof english> = (await import(`../messages/${language}.json`)).default;
  return words.common ? (words as typeof english) : english;
}

/** For files such as the sitemap and the Markdown pages, which Next.js makes outside a page. */
export const translatorOf = async (language: Language) =>
  createTranslator({ locale: language, messages: await messagesOf(language) });

/** Every word, as useTranslations() and getTranslations() give them. */
export type AllWords = ReturnType<typeof useTranslations<never>>;
/** The words of one part, as useTranslations("steps") gives them. */
export type WordsOf<Part extends NamespaceKeys<Messages, NestedKeyOf<Messages>>> = ReturnType<
  typeof useTranslations<Part>
>;
