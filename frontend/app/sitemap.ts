import type { MetadataRoute } from "next";
import { LANGUAGE_CODES, pathIn } from "@/i18n/languages";
import { SITE_URL } from "@/lib/content";
import { inEveryLanguage } from "@/lib/seo";

/** Each page in each language, and with each of them the others, which is what Google asks for. */
export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/sign-up", "/sign-in", "/privacy", "/terms"].flatMap((path) => {
    const languages = Object.fromEntries(
      Object.entries(inEveryLanguage(path)).map(([code, address]) => [code, SITE_URL + address]),
    );
    return LANGUAGE_CODES.map((language) => ({
      url: SITE_URL + pathIn(language, path),
      alternates: { languages },
    }));
  });
}
