import { expect, test } from "vitest";
import { FEATURES, PRIVACY, QUESTIONS, STEPS } from "@/lib/content";
import { articleMarkdown, homeMarkdown, llmsTxt } from "@/lib/markdown";
import { structuredData } from "@/lib/seo";

test("the Markdown home page says everything the page says", () => {
  const text = homeMarkdown();
  const said = [
    ...STEPS.flatMap((step) => [step.title, step.text]),
    ...FEATURES.flatMap((item) => [item.title, item.text]),
    ...QUESTIONS.flatMap((item) => [item.question, item.answer]),
  ];
  for (const line of said) expect(text).toContain(line);
  expect(articleMarkdown(PRIVACY, "/privacy")).toContain(PRIVACY.sections.at(-1)!.text[0]);
});

test("search engines get the same questions as readers", () => {
  const faq = structuredData["@graph"].find((item) => item["@type"] === "FAQPage")!;
  expect(faq.mainEntity).toHaveLength(QUESTIONS.length);
});

test("llms.txt has a title, a summary and links to Markdown", () => {
  expect(llmsTxt()).toMatch(/^# .+\n\n> .+\n/);
  expect(llmsTxt()).toContain("/index.md)");
});
