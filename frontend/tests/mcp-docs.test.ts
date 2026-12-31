import { readFileSync } from "node:fs";
import { createTranslator } from "next-intl";
import { describe, expect, it, test } from "vitest";
import { type Language, LANGUAGE_CODES } from "@/i18n/languages";
import { guides, MCP_LIMITS, MCP_TOOLS, MCP_URL, mcpGuide } from "@/lib/docs";
import { guidesMarkdown, llmsTxt, mcpMarkdown } from "@/lib/markdown";
import { guideData } from "@/lib/seo";
import { words } from "./words";

const api = (name: string) => readFileSync(`../backend/app/mcp_server/${name}.py`, "utf8");

describe("the guide says what the API does", () => {
  it("lists every tool, in the same order", () => {
    const tools = [...api("server").matchAll(/^@tool\([^\n]*\)\nasync def (\w+)\(/gm)];
    expect(tools.map(([, name]) => name)).toEqual([...MCP_TOOLS]);
  });

  it("names the limits", () => {
    const number = (file: string, name: string) =>
      Number(api(file).match(new RegExp(`^${name} = (?:dt\\.timedelta\\(days=)?(\\d+)`, "m"))?.[1]);
    expect({
      calls: number("server", "CALLS_PER_MINUTE"),
      searches: number("server", "SEARCHES_PER_MINUTE"),
      asks: number("server", "ANSWERS_PER_MINUTE"),
      apps: number("connections", "MAX_APPS"),
      keys: number("connections", "MAX_KEYS"),
      days: number("connections", "REFRESH_LIFE"),
    }).toEqual(MCP_LIMITS);
  });
});

test("the settings to copy are valid and have the address", () => {
  const code = mcpGuide(words).sections.flatMap((section) =>
    section.blocks.flatMap((block) => ("code" in block ? [block.code] : [])),
  );
  expect(code).toHaveLength(5);
  for (const each of code) {
    expect(each).toContain(MCP_URL);
    if (each.startsWith("{")) expect(JSON.parse(each)).toHaveProperty("mcpServers.askmystuff.url");
  }
});

test("the Markdown says everything the page says", () => {
  const text = mcpMarkdown(words);
  const guide = mcpGuide(words);
  for (const section of guide.sections) {
    expect(text).toContain(`## ${section.title}`);
    for (const block of section.blocks) {
      const said =
        "text" in block
          ? [block.text]
          : "code" in block
            ? [block.code]
            : "steps" in block
              ? block.steps
              : "list" in block
                ? block.list
                : block.terms.flatMap((term) => [term.name, term.text]);
      for (const line of said) expect(text).toContain(line);
    }
  }
  for (const { href } of guides(words)) expect(guidesMarkdown(words)).toContain(`${href})`);
  expect(llmsTxt(words, "hi")).toContain("/hi/docs/mcp.md)");
});

test("search engines learn where the guide stands and what can go wrong", () => {
  const [article, path, faq] = guideData(words, "en", mcpGuide(words), "/docs/mcp")["@graph"];
  expect(article).toMatchObject({
    "@type": "TechArticle",
    url: expect.stringMatching(/docs\/mcp$/),
  });
  expect(path).toMatchObject({ "@type": "BreadcrumbList" });
  expect(faq).toMatchObject({ "@type": "FAQPage", mainEntity: { length: 5 } });
});

it.each(LANGUAGE_CODES)("the guide has all its values in %s", (language: Language) => {
  const messages = JSON.parse(readFileSync(`messages/${language}.json`, "utf8"));
  const t = createTranslator({
    locale: language,
    messages,
    onError: (error) => {
      throw error;
    },
  }) as unknown as typeof words;
  expect(JSON.stringify(mcpGuide(t))).not.toMatch(/\{(host|calls|asks|apps|keys|days)/);
});
