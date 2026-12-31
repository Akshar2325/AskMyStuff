import { fileIn, type Language } from "@/i18n/languages";
import { type AllWords, translatorOf } from "@/i18n/messages";
import {
  type Article,
  features,
  MAKER,
  NAME,
  privacy,
  questions,
  SITE_URL,
  steps,
  terms,
} from "./content";

const MADE_BY = `[${MAKER.name}](${MAKER.url})`;

/** One text file per language. The language is part of its address, which it is not for a page. */
export const textFile =
  (type: "markdown" | "plain", write: (t: AllWords, language: Language) => string) =>
  async (_: Request, { params }: { params: Promise<{ locale: string }> }) => {
    const language = (await params).locale as Language;
    return new Response(write(await translatorOf(language), language), {
      headers: { "Content-Type": `text/${type}; charset=utf-8` },
    });
  };

const page = (t: AllWords, title: string, address: string, body: string[]) =>
  [`# ${title}`, t("markdown.webPage", { address: SITE_URL + address }), ...body].join("\n\n") +
  "\n";

export function homeMarkdown(t: AllWords) {
  return page(t, `${NAME}: ${t("landing.title")}`, "/", [
    t("landing.text"),
    `## ${t("markdown.how")}`,
    steps(t)
      .map((step, index) => `${index + 1}. **${step.title}.** ${step.text}`)
      .join("\n"),
    `## ${t("markdown.inside")}`,
    ...features(t).map((item) => `### ${item.title}\n\n${item.text}`),
    `## ${t("markdown.questions")}`,
    ...questions(t).map((item) => `### ${item.question}\n\n${item.answer}`),
    `## ${t("markdown.start")}`,
    `- [${t("markdown.createAccount")}](${SITE_URL}/sign-up)\n- [${t("markdown.signIn")}](${SITE_URL}/sign-in)`,
    t("markdown.madeBy", { maker: MADE_BY }),
  ]);
}

const article = (t: AllWords, { title, intro, sections }: Article, address: string) =>
  page(t, title, address, [
    intro,
    ...sections.map((section) => `## ${section.title}\n\n${section.text.join("\n\n")}`),
  ]);

export const privacyMarkdown = (t: AllWords) => article(t, privacy(t), "/privacy");
export const termsMarkdown = (t: AllWords) => article(t, terms(t), "/terms");

export const everythingMarkdown = (t: AllWords) =>
  [homeMarkdown, privacyMarkdown, termsMarkdown].map((write) => write(t)).join("\n---\n\n");

/** The index described at llmstxt.org. */
export function llmsTxt(t: AllWords, language: Language) {
  const link = (file: string) => SITE_URL + fileIn(language, file);
  return `# ${NAME}

> ${t("meta.site.description")}

${t("markdown.about", { address: `${SITE_URL}/app`, maker: MADE_BY })}

## ${t("markdown.pages")}

- [${t("markdown.home")}](${link("/index.md")}): ${t("markdown.homeAbout")}
- [${t("markdown.privacy")}](${link("/privacy.md")}): ${t("markdown.privacyAbout")}
- [${t("markdown.terms")}](${link("/terms.md")}): ${t("markdown.termsAbout")}

## ${t("markdown.optional")}

- [${t("markdown.allPages")}](${link("/llms-full.txt")})
- [${t("markdown.createAccount")}](${SITE_URL}/sign-up)
`;
}
