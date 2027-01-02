import { fileIn, type Language } from "@/i18n/languages";
import { type AllWords, translatorOf } from "@/i18n/messages";
import {
  type Article,
  features,
  MAKER,
  NAME,
  ownDomainGuide,
  privacy,
  questions,
  SITE_URL,
  steps,
  terms,
} from "./content";
import { type Block, type Guide, guides, mcpGuide } from "./docs";
import { MAX_PAGES } from "./files";
import { type Picture, pictures } from "./pictures";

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
    ...sections.map(({ title, text, steps = [] }) =>
      [`## ${title}`, ...text, steps.map((step, index) => `${index + 1}. ${step}`).join("\n")]
        .filter(Boolean)
        .join("\n\n"),
    ),
  ]);

export const privacyMarkdown = (t: AllWords) => article(t, privacy(t), "/privacy");
export const termsMarkdown = (t: AllWords) => article(t, terms(t), "/terms");
export const ownDomainMarkdown = (t: AllWords) => article(t, ownDomainGuide(t), "/docs/own-domain");

const block = (part: Block) => {
  if ("text" in part) return part.text;
  if ("code" in part) return `\`\`\`\n${part.code}\n\`\`\``;
  if ("steps" in part) return part.steps.map((step, index) => `${index + 1}. ${step}`).join("\n");
  if ("list" in part) return part.list.map((item) => `- ${item}`).join("\n");
  return part.terms
    .map(({ name, text, code }) => (code ? `- \`${name}\`: ${text}` : `### ${name}\n\n${text}`))
    .join(part.terms[0]?.code ? "\n" : "\n\n");
};

const guide = (t: AllWords, { title, intro, address, sections }: Guide, path: string) =>
  page(t, title, path, [
    intro,
    ...(address ? [`${address.label}: \`${address.value}\``] : []),
    ...sections.map((section) =>
      [`## ${section.title}`, ...section.blocks.map(block)].join("\n\n"),
    ),
  ]);

export const mcpMarkdown = (t: AllWords) => guide(t, mcpGuide(t), "/docs/mcp");

export const guidesMarkdown = (t: AllWords) =>
  page(t, t("docs.title"), "/docs", [
    t("docs.intro"),
    guides(t)
      .map((item) => `- [${item.title}](${SITE_URL}${item.href}): ${item.text}`)
      .join("\n"),
  ]);

export function tourMarkdown(t: AllWords) {
  const { shots, phones, logos } = pictures(t);
  const show = (picture: Picture) => `![${picture.alt}](${SITE_URL}${picture.src})`;
  return page(t, t("tour.title"), "/tour", [
    ...shots.map((shot) => `## ${shot.title}\n\n${shot.text}\n\n${show(shot)}`),
    `## ${t("tour.phone.title")}\n\n${t("tour.phone.text")}`,
    ...phones.map(show),
    `## ${t("tour.logo.title")}\n\n${t("tour.logo.text")}`,
    ...logos.map(show),
  ]);
}

export const everythingMarkdown = (t: AllWords) =>
  [homeMarkdown, tourMarkdown, mcpMarkdown, ownDomainMarkdown, privacyMarkdown, termsMarkdown]
    .map((write) => write(t))
    .join("\n---\n\n");

/** The index described at llmstxt.org. */
export function llmsTxt(t: AllWords, language: Language) {
  const link = (file: string) => SITE_URL + fileIn(language, file);
  return `# ${NAME}

> ${t("meta.site.description")}

${t("markdown.about", { address: `${SITE_URL}/app`, maker: MADE_BY, pages: MAX_PAGES })}

## ${t("markdown.pages")}

- [${t("markdown.home")}](${link("/index.md")}): ${t("markdown.homeAbout")}
- [${t("markdown.tour")}](${link("/tour.md")}): ${t("markdown.tourAbout")}
- [${t("markdown.ownDomain")}](${link("/docs/own-domain.md")}): ${t("markdown.ownDomainAbout")}
- [${t("markdown.privacy")}](${link("/privacy.md")}): ${t("markdown.privacyAbout")}
- [${t("markdown.terms")}](${link("/terms.md")}): ${t("markdown.termsAbout")}

## ${t("markdown.guides")}

- [${t("markdown.mcp")}](${link("/docs/mcp.md")}): ${t("markdown.mcpAbout")}

## ${t("markdown.optional")}

- [${t("markdown.allPages")}](${link("/llms-full.txt")})
- [${t("markdown.createAccount")}](${SITE_URL}/sign-up)
`;
}
