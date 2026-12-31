import type { Metadata } from "next";
import { DESCRIPTION, MAKER, NAME, QUESTIONS, SITE_URL, STEPS, TAGLINE } from "./content";

/** Metadata for a page that search engines and AI agents should find. */
export function publicPage(path: string, title: string | null, description: string): Metadata {
  return {
    ...(title && { title }),
    description,
    alternates: {
      canonical: path,
      types: { "text/markdown": path === "/" ? "/index.md" : `${path}.md` },
    },
    openGraph: {
      type: "website",
      siteName: NAME,
      locale: "en",
      url: path,
      title: title ? `${title} | ${NAME}` : NAME,
      description,
      // A page with its own openGraph does not inherit the image file in app/.
      images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: TAGLINE }],
    },
    twitter: { card: "summary_large_image" },
  };
}

/** For pages that only make sense to the person using them. */
export const hiddenPage = (title: string): Metadata => ({
  title,
  robots: { index: false, follow: false },
});

/** schema.org facts about the site. It lists only what the page itself says. */
export const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Person",
      "@id": `${SITE_URL}/#maker`,
      name: MAKER.name,
      url: MAKER.url,
      sameAs: MAKER.links.map((link) => link.href),
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: `${SITE_URL}/`,
      name: NAME,
      description: DESCRIPTION,
      inLanguage: "en",
      author: { "@id": `${SITE_URL}/#maker` },
    },
    {
      "@type": "WebApplication",
      "@id": `${SITE_URL}/#app`,
      url: `${SITE_URL}/`,
      name: NAME,
      description: DESCRIPTION,
      applicationCategory: "ProductivityApplication",
      operatingSystem: "Any",
      browserRequirements: "Requires JavaScript",
      author: { "@id": `${SITE_URL}/#maker` },
      image: `${SITE_URL}/icons/icon-512.png`,
      featureList: [
        "Answers only from uploaded files",
        "Links every claim to the exact passage",
        "Says so when the files do not cover a question",
        "Reads PDF, DOCX, TXT and MD files",
        "Projects that keep the files of one topic apart",
        "Shares a chat by link, read-only and with its sources, until you turn the link off",
        "Saves all your data as one ZIP file",
      ],
    },
    {
      "@type": "HowTo",
      name: "How to ask questions about your files",
      step: STEPS.map((step, index) => ({
        "@type": "HowToStep",
        position: index + 1,
        name: step.title,
        text: step.text,
      })),
    },
    {
      "@type": "FAQPage",
      "@id": `${SITE_URL}/#questions`,
      mainEntity: QUESTIONS.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: { "@type": "Answer", text: item.answer },
      })),
    },
  ],
};
