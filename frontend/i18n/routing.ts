import { defineRouting } from "next-intl/routing";
import { DEFAULT_LANGUAGE, LANGUAGE_CODES } from "./languages";

/** English addresses have no prefix. The cookie remembers the language someone chose. */
export const routing = defineRouting({
  locales: LANGUAGE_CODES,
  defaultLocale: DEFAULT_LANGUAGE,
  localePrefix: "as-needed",
  localeCookie: { name: "NEXT_LOCALE", maxAge: 60 * 60 * 24 * 365 },
  // lib/seo.ts and the sitemap name the other languages, and only for public pages.
  alternateLinks: false,
});
