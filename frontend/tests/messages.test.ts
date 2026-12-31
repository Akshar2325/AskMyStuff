import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type MessageFormatElement, parse, TYPE } from "@formatjs/icu-messageformat-parser";
import { describe, expect, it, test } from "vitest";
import { type Language, LANGUAGE_CODES } from "@/i18n/languages";
import english from "@/messages/en.json";

type Tree = { [key: string]: string | Tree };

/** Every text with the path of its key: "chat.box.send". */
const flat = (tree: Tree, path = ""): [string, string][] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string" ? [[path + key, value]] : flat(value, `${path}${key}.`),
  );

/** The values and tags a text uses, without repeats: "count:plural", "<link>". */
function parts(text: string): string[] {
  const found = new Set<string>();
  const visit = (elements: MessageFormatElement[]) => {
    for (const element of elements) {
      if (element.type === TYPE.tag) {
        found.add(`<${element.value}>`);
        visit(element.children);
      } else if (element.type === TYPE.plural || element.type === TYPE.select) {
        found.add(`${element.value}:${TYPE[element.type]}`);
        Object.values(element.options).forEach((option) => visit(option.value));
      } else if (element.type !== TYPE.literal && element.type !== TYPE.pound) {
        found.add(`${element.value}:${TYPE[element.type]}`);
      }
    }
  };
  visit(parse(text));
  return [...found].sort();
}

const read = (language: Language) =>
  JSON.parse(readFileSync(join("messages", `${language}.json`), "utf8")) as Tree;
const expected = new Map(flat(english as Tree));

test("there is one file for each language and no other", () => {
  const files = readdirSync("messages").filter((name) => name.endsWith(".json"));
  expect(files.sort()).toEqual(LANGUAGE_CODES.map((language) => `${language}.json`).sort());
});

describe.each(LANGUAGE_CODES)("messages/%s.json", (language) => {
  const words = read(language);
  const texts = flat(words);
  // An empty file is a language that waits for its translation. The site shows English then.
  const waiting = texts.length === 0 && language !== "en";

  it.skipIf(waiting)("has the same keys as English, in the same order", () => {
    expect(texts.map(([key]) => key)).toEqual([...expected.keys()]);
  });

  it.skipIf(waiting)("names a button the way the button itself is called", () => {
    const text = new Map(texts);
    for (const [button, ...places] of [
      ["share.action", "share.list.empty", "privacy.sharing.copy", "questions.sharing.answer"],
      ["share.action", "ownDomainGuide.share.address"],
      ["share.turnOff", "ownDomainGuide.share.address"],
      ["settings.ownDomain.title", "questions.ownDomain.answer"],
      ["settings.ownDomain.title", "ownDomainGuide.before.offered", "ownDomainGuide.connect.enter"],
      ["ownDomain.connect", "ownDomainGuide.connect.enter"],
      ["ownDomain.check", "ownDomainGuide.connect.wait"],
      ["ownDomain.status.working", "ownDomainGuide.connect.wait"],
      ["ownDomain.status.broken", "ownDomainGuide.trouble.broken"],
      ["ownDomain.remove", "ownDomainGuide.remove.press"],
      ["export.action", "privacy.export.text"],
      ["install.action", "questions.app.answer"],
      ["files.again", "settings.ai.offline"],
      ["connections.title", "connect.later", "docs.mcp.key.make", "docs.mcp.off.text"],
      ["connections.make", "docs.mcp.key.make"],
      ["connections.disconnect", "docs.mcp.off.text"],
      ["connect.allow", "docs.mcp.start.allow"],
      ["connect.chats.title", "docs.mcp.sees.chats"],
      ["footer.guides", "questions.apps.answer"],
    ])
      for (const place of places) expect(text.get(place), place).toContain(text.get(button));
  });

  it.skipIf(waiting)("has text everywhere, with the values and tags of the English one", () => {
    for (const [key, text] of texts) {
      expect(text.trim(), key).not.toBe("");
      expect(parts(text), key).toEqual(parts(expected.get(key) ?? ""));
    }
  });
});
