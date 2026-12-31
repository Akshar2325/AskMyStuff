import { defineRouting } from "next-intl/routing";
import { DEFAULT_LANGUAGE, LANGUAGE_CODES } from "./languages";

export const LANGUAGE_COOKIE = { name: "NEXT_LOCALE", maxAge: 60 * 60 * 24 * 365 };

/** A page has one address in every language. The cookie remembers the language someone chose. */
export const routing = defineRouting({
  locales: LANGUAGE_CODES,
  defaultLocale: DEFAULT_LANGUAGE,
  localePrefix: "never",
  localeCookie: LANGUAGE_COOKIE,
  alternateLinks: false,
});
