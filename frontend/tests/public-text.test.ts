import { expect, test } from "vitest";
import { features, privacy, questions, steps, terms } from "@/lib/content";
import { everythingMarkdown, homeMarkdown, llmsTxt } from "@/lib/markdown";
import { inEveryLanguage, structuredData } from "@/lib/seo";
import { words } from "./words";

test("the Markdown pages say everything the pages say", () => {
  const said = [
    ...steps(words).flatMap((step) => [step.title, step.text]),
    ...features(words).flatMap((item) => [item.title, item.text]),
    ...questions(words).flatMap((item) => [item.question, item.answer]),
  ];
  for (const line of said) expect(homeMarkdown(words, "en")).toContain(line);
  const everything = everythingMarkdown(words, "en");
  for (const { title, text } of [...privacy(words).sections, ...terms(words).sections])
    for (const line of [title, ...text]) expect(everything).toContain(line);
});

test("search engines get the same questions as readers", () => {
  const faq = structuredData(words, "en")["@graph"].find((item) => item["@type"] === "FAQPage");
  expect(faq).toMatchObject({ mainEntity: { length: questions(words).length } });
});

test("llms.txt has a title, a summary and links to Markdown", () => {
  expect(llmsTxt(words, "en")).toMatch(/^# .+\n\n> .+\n/);
  expect(llmsTxt(words, "en")).toContain("/index.md)");
});

test("a language has its own addresses, and English has none", () => {
  expect(llmsTxt(words, "hi")).toContain("/hi/privacy.md)");
  expect(homeMarkdown(words, "hi")).toMatch(/^Web page: http.+\/hi$/m);
  expect(structuredData(words, "hi")["@graph"][1]).toMatchObject({ inLanguage: "hi" });
  expect(inEveryLanguage("/privacy")).toMatchObject({
    en: "/privacy",
    hi: "/hi/privacy",
    "x-default": "/privacy",
  });
  expect(inEveryLanguage("/").hi).toBe("/hi");
});
