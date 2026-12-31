import type { Metadata, Viewport } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { fileIn, type Language, LANGUAGES } from "@/i18n/languages";
import type { AllWords } from "@/i18n/messages";
import { MAKER, NAME, questions, SITE_URL, steps } from "./content";
import type { Guide } from "./docs";
import { allPictures, pictures } from "./pictures";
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
    manifest: fileIn(language, "/manifest.webmanifest"),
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

/** Metadata for a page that search engines and AI agents should find. The words are in "meta". */
export async function publicPage(
  path: string,
  name:
    "site" | "tour" | "ownDomain" | "privacy" | "terms" | "guides" | "mcp" | "signIn" | "signUp",
  { markdown = false } = {},
): Promise<Metadata> {
  const [language, t] = [await getLocale(), await getTranslations()];
  const [title, description] = [t(`meta.${name}.title`), t(`meta.${name}.description`)];
  const home = path === "/";
  return {
    title: home ? { absolute: title } : title,
    description,
    // Without this a search engine may show only a small preview of a picture.
    robots: { index: true, follow: true, "max-image-preview": "large" },
    alternates: {
      canonical: path,
      ...(markdown && {
        types: { "text/markdown": fileIn(language, home ? "/index.md" : `${path}.md`) },
      }),
    },
    openGraph: {
      type: "website",
      siteName: NAME,
      locale: LANGUAGES[language].region,
      url: path,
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
    | "verifyEmail"
    | "twoStep"
    | "notMe"
    | "forgotPassword"
    | "resetPassword"
    | "onboarding"
    | "connect"
    | "app",
): Promise<Metadata> {
  const t = await getTranslations("meta");
  return { title: t(name), robots: { index: false, follow: false } };
}

/** schema.org facts about the site. It lists only what the page itself says. */
export function structuredData(t: AllWords, language: Language) {
  const home = `${SITE_URL}/`;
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
        screenshot: pictures(t).shots.map((shot) => SITE_URL + shot.src),
        featureList: (
          [
            "onlyFiles",
            "exactPassage",
            "saysNo",
            "formats",
            "projects",
            "sharing",
            "export",
            "apps",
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

/** What a guide is about and where it stands, and its problems as questions. */
export function guideData(t: AllWords, language: Language, guide: Guide, path: string) {
  const url = SITE_URL + path;
  const inLanguage = LANGUAGES[language].tag;
  const problems = guide.sections.find((section) => section.id === "problems");
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        "@id": `${url}#guide`,
        url,
        inLanguage,
        headline: guide.title,
        description: guide.intro,
        author: { "@type": "Person", name: MAKER.name, url: MAKER.url },
        about: { "@id": `${SITE_URL}/#app` },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: t("docs.title"), item: `${SITE_URL}/docs` },
          { "@type": "ListItem", position: 2, name: guide.title, item: url },
        ],
      },
      ...(problems?.blocks ?? []).flatMap((block) =>
        "terms" in block
          ? [
              {
                "@type": "FAQPage",
                inLanguage,
                mainEntity: block.terms.map((item) => ({
                  "@type": "Question",
                  name: item.name,
                  acceptedAnswer: { "@type": "Answer", text: item.text },
                })),
              },
            ]
          : [],
      ),
    ],
  };
}

/** What is on each picture of the tour and who made it, for image search. */
export const pictureData = (t: AllWords) => ({
  "@context": "https://schema.org",
  "@graph": allPictures(t).map((picture) => ({
    "@type": "ImageObject",
    contentUrl: SITE_URL + picture.src,
    name: picture.alt,
    width: picture.width,
    height: picture.height,
    creator: { "@type": "Person", name: MAKER.name, url: MAKER.url },
    creditText: NAME,
  })),
});
