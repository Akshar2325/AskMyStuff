import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { locale as languageOfPage } from "next/root-params";
import { messagesOf } from "./messages";
import { routing } from "./routing";

export default getRequestConfig(async (request) => {
  // The 404 page is outside app/[locale], so there the language comes from proxy.ts. Only touching
  // `requestLocale` reads the headers, and then no page could be made ahead and cached.
  const asked = request.locale ?? (await languageOfPage()) ?? (await request.requestLocale);
  const language = hasLocale(routing.locales, asked) ? asked : routing.defaultLocale;
  return { locale: language, messages: await messagesOf(language) };
});
