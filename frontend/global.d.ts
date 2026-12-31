import type { Language } from "./i18n/languages";
import type words from "./messages/en.json";

declare module "next-intl" {
  interface AppConfig {
    Locale: Language;
    Messages: typeof words;
  }
}
