import {
  type Article,
  DESCRIPTION,
  FEATURES,
  MAKER,
  NAME,
  QUESTIONS,
  SITE_URL,
  STEPS,
  SUMMARY,
  TAGLINE,
} from "./content";

const page = (title: string, path: string, body: string[]) =>
  [`# ${title}`, `Web page: ${SITE_URL}${path}`, ...body].join("\n\n") + "\n";

export const homeMarkdown = () =>
  page(`${NAME}: ${TAGLINE}`, "/", [
    SUMMARY,
    "## How it works",
    STEPS.map((step, index) => `${index + 1}. **${step.title}.** ${step.text}`).join("\n"),
    "## What’s inside",
    ...FEATURES.map((item) => `### ${item.title}\n\n${item.text}`),
    "## Questions",
    ...QUESTIONS.map((item) => `### ${item.question}\n\n${item.answer}`),
    "## Start",
    `- [Create an account](${SITE_URL}/sign-up)\n- [Sign in](${SITE_URL}/sign-in)`,
    `Made by [${MAKER.name}](${MAKER.url}).`,
  ]);

export const articleMarkdown = (article: Article, path: string) =>
  page(article.title, path, [
    article.intro,
    ...article.sections.map((section) => `## ${section.title}\n\n${section.text.join("\n\n")}`),
  ]);

/** The index described at llmstxt.org. */
export const llmsTxt = () => `# ${NAME}

> ${DESCRIPTION}

${NAME} is a web app. It does not search the web, and it tells the user when their files do not cover a question. It reads PDF, DOCX, TXT and MD files up to 10 MB and 200 pages. Using it needs an account, and everything under ${SITE_URL}/app is private to that account. It was made by [${MAKER.name}](${MAKER.url}).

## Pages

- [Home](${SITE_URL}/index.md): what it does, how it works and common questions
- [Privacy](${SITE_URL}/privacy.md): what is stored, what goes to an AI provider and how to delete it
- [Terms](${SITE_URL}/terms.md): rules for using the app

## Optional

- [All pages in one file](${SITE_URL}/llms-full.txt)
- [Create an account](${SITE_URL}/sign-up)
`;

export const textResponse = (body: string, type: "markdown" | "plain") =>
  new Response(body, { headers: { "Content-Type": `text/${type}; charset=utf-8` } });
