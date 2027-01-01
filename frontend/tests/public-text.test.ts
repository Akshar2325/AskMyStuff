import { expect, test } from "vitest";
import { features, ownDomainGuide, privacy, questions, steps, terms } from "@/lib/content";
import { everythingMarkdown, homeMarkdown, llmsTxt } from "@/lib/markdown";
import { structuredData } from "@/lib/seo";
import { words } from "./words";

test("the Markdown pages say everything the pages say", () => {
  const said = [
    ...steps(words).flatMap((step) => [step.title, step.text]),
    ...features(words).flatMap((item) => [item.title, item.text]),
    ...questions(words).flatMap((item) => [item.question, item.answer]),
  ];
  for (const line of said) expect(homeMarkdown(words)).toContain(line);
  const everything = everythingMarkdown(words);
  for (const article of [ownDomainGuide(words), privacy(words), terms(words)])
    for (const { title, text, steps = [] } of article.sections)
      for (const line of [title, ...text, ...steps]) expect(everything).toContain(line);
});

test("search engines get the same questions as readers", () => {
  const faq = structuredData(words, "en")["@graph"].find((item) => item["@type"] === "FAQPage");
  expect(faq).toMatchObject({ mainEntity: { length: questions(words).length } });
});

test("llms.txt has a title, a summary and links to Markdown", () => {
  expect(llmsTxt(words, "en")).toMatch(/^# .+\n\n> .+\n/);
  expect(llmsTxt(words, "en")).toContain("/index.md)");
});

test("a page has one address in every language, and only files have their own", () => {
  expect(llmsTxt(words, "hi")).toContain("/hi/privacy.md)");
  expect(homeMarkdown(words)).toMatch(/^Web page: https?:\/\/[^/]+\/$/m);
  expect(structuredData(words, "hi")["@graph"][1]).toMatchObject({
    inLanguage: "hi",
    url: expect.stringMatching(/^https?:\/\/[^/]+\/$/),
  });
});
