import type { Metadata, Viewport } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import {
  DEFAULT_LANGUAGE,
  type Language,
  LANGUAGE_CODES,
  LANGUAGES,
  pathIn,
} from "@/i18n/languages";
import type { AllWords } from "@/i18n/messages";
import { MAKER, NAME, questions, SITE_URL, steps } from "./content";
import { BAR } from "./theme-script";

/** For every page, unless the page says something else. */
export async function siteMetadata(): Promise<Metadata> {
  const [language, t] = [await getLocale(), await getTranslations("meta.site")];
  return {
    metadataBase: new URL(SITE_URL),
    applicationName: NAME,
    authors: [{ name: MAKER.name, url: MAKER.url }],
    creator: MAKER.name,
    title: { default: t("title"), template: `%s | ${NAME}` },
    description: t("description"),
    manifest: pathIn(language, "/manifest.webmanifest"),
    appleWebApp: { capable: true, title: NAME, statusBarStyle: "default" },
    formatDetection: { telephone: false },
  };
}

export const siteViewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: BAR.light },
    { media: "(prefers-color-scheme: dark)", color: BAR.dark },
  ],
};

/** The same page in every language, for search engines. "x-default" is for everyone else. */
export const inEveryLanguage = (path: string): Record<string, string> => ({
  ...Object.fromEntries(LANGUAGE_CODES.map((language) => [language, pathIn(language, path)])),
  "x-default": pathIn(DEFAULT_LANGUAGE, path),
});

/** Metadata for a page that search engines and AI agents should find. The words are in "meta". */
export async function publicPage(
  path: string,
  name: "site" | "privacy" | "terms" | "signIn" | "signUp",
  { markdown = false } = {},
): Promise<Metadata> {
  const [language, t] = [await getLocale(), await getTranslations()];
  const [title, description] = [t(`meta.${name}.title`), t(`meta.${name}.description`)];
  const home = path === "/";
  const address = pathIn(language, path);
  return {
    title: home ? { absolute: title } : title,
    description,
    alternates: {
      canonical: address,
      languages: inEveryLanguage(path),
      ...(markdown && {
        types: { "text/markdown": pathIn(language, home ? "/index.md" : `${path}.md`) },
      }),
    },
    openGraph: {
      type: "website",
      siteName: NAME,
      locale: LANGUAGES[language].region,
      alternateLocale: LANGUAGE_CODES.filter((code) => code !== language).map(
        (code) => LANGUAGES[code].region,
      ),
      url: address,
      title: home ? NAME : `${title} | ${NAME}`,
      description,
      // A page with its own openGraph does not inherit the image file in app/.
      images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: t("landing.title") }],
    },
    twitter: { card: "summary_large_image" },
  };
}

/** For pages that only make sense to the person using them. */
export async function hiddenPage(
  name:
    "verifyEmail" | "twoStep" | "notMe" | "forgotPassword" | "resetPassword" | "onboarding" | "app",
): Promise<Metadata> {
  const t = await getTranslations("meta");
  return { title: t(name), robots: { index: false, follow: false } };
}

/** schema.org facts about the site. It lists only what the page itself says. */
export function structuredData(t: AllWords, language: Language) {
  const home = SITE_URL + pathIn(language, "/");
  const site = { url: home, name: NAME, description: t("meta.site.description") };
  const maker = { "@id": `${SITE_URL}/#maker` };
  const inLanguage = LANGUAGES[language].tag;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Person",
        ...maker,
        name: MAKER.name,
        url: MAKER.url,
        sameAs: MAKER.links.map((link) => link.href),
      },
      { "@type": "WebSite", "@id": `${home}#website`, ...site, inLanguage, author: maker },
      {
        "@type": "WebApplication",
        "@id": `${home}#app`,
        ...site,
        inLanguage,
        applicationCategory: "ProductivityApplication",
        operatingSystem: "Any",
        browserRequirements: t("meta.facts.requires"),
        author: maker,
        image: `${SITE_URL}/icons/icon-512.png`,
        featureList: (
          [
            "onlyFiles",
            "exactPassage",
            "saysNo",
            "formats",
            "projects",
            "sharing",
            "export",
          ] as const
        ).map((fact) => t(`meta.facts.${fact}`)),
      },
      {
        "@type": "HowTo",
        inLanguage,
        name: t("meta.facts.howTo"),
        step: steps(t).map((step, index) => ({
          "@type": "HowToStep",
          position: index + 1,
          name: step.title,
          text: step.text,
        })),
      },
      {
        "@type": "FAQPage",
        "@id": `${home}#questions`,
        inLanguage,
        mainEntity: questions(t).map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: { "@type": "Answer", text: item.answer },
        })),
      },
    ],
  };
}
