/**
 * The languages of the website, in the order of the language menu. A page has the same address
 * in all of them. A new language needs a line here and a file in messages/.
 */
export const LANGUAGES = {
  en: { name: "English", tag: "en", region: "en_US", speech: "en-IN" },
  hi: { name: "हिन्दी", tag: "hi", region: "hi_IN", speech: "hi-IN" },
  gu: { name: "ગુજરાતી", tag: "gu", region: "gu_IN", speech: "gu-IN" },
  es: { name: "Español", tag: "es", region: "es_ES", speech: "es-ES" },
  fr: { name: "Français", tag: "fr", region: "fr_FR", speech: "fr-FR" },
  de: { name: "Deutsch", tag: "de", region: "de_DE", speech: "de-DE" },
  nl: { name: "Nederlands", tag: "nl", region: "nl_NL", speech: "nl-NL" },
  pt: { name: "Português", tag: "pt-BR", region: "pt_BR", speech: "pt-BR" },
  zh: { name: "简体中文", tag: "zh-Hans", region: "zh_CN", speech: "zh-CN" },
  ja: { name: "日本語", tag: "ja", region: "ja_JP", speech: "ja-JP" },
} as const satisfies Record<
  string,
  {
    /** In the language itself, so people find it without reading English. */
    name: string;
    /** For <html lang>, which decides the fonts. */
    tag: string;
    /** For Open Graph. */
    region: string;
    /** For the microphone. */
    speech: string;
  }
>;

export type Language = keyof typeof LANGUAGES;
export const LANGUAGE_CODES = Object.keys(LANGUAGES) as Language[];
export const DEFAULT_LANGUAGE = "en";

/** The address of a file that is made for each language: fileIn("hi", "/privacy.md") is
 *  /hi/privacy.md. Only files have one, pages do not. */
export const fileIn = (language: Language, file: string) =>
  language === DEFAULT_LANGUAGE ? file : `/${language}${file}`;

/** For Next.js: make this page or file once for every language. */
export const everyLanguage = () => LANGUAGE_CODES.map((locale) => ({ locale }));
