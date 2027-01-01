import { gapAfter } from "@/components/marketing/line-breaks";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import { answerText, errorText, isStartOfFixedReply, SAVED, savedText } from "@/lib/api-text";
import english from "@/messages/en.json";
import { words } from "./words";

const API = "../backend/app";
/** The Python code, with strings that are split over lines put together again. */
const code = readdirSync(API, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".py"))
  .map((name) => readFileSync(join(API, name), "utf8"))
  .join("\n")
  .replace(/"\s*\n\s*f?"/g, "");

/** Another language, made by changing the texts that are looked at here. */
const loud = createTranslator({
  locale: "en",
  messages: {
    ...english,
    saved: Object.fromEntries(
      Object.entries(english.saved).map(([key, text]) => [key, `!${text}`]),
    ) as unknown as typeof english.saved,
  },
});

describe("sentences from the API", () => {
  it("has a text for every error code", () => {
    const codes = [...code.matchAll(/(?:AppError|_refuse)\(\s*(?:\d+,\s*)?"(\w+)"/g)];
    expect(codes.length).toBeGreaterThan(30);
    for (const [, name] of codes)
      expect({ ...english.errors, ...english.appErrors }, name).toHaveProperty(name);
  });

  it("knows each stored sentence as the API writes it", () => {
    for (const [known] of SAVED) {
      if (typeof known === "string") expect(code).toContain(known);
    }
  });

  it("knows every reason the API stores with a file or an answer", () => {
    const reasons = [
      ...code.matchAll(
        /(?:UnreadableFile\(|self\.fail\(|self\.failure = |reason = )\s*f?"([^"]+)"/g,
      ),
      ...code
        .slice(code.indexOf("def explain_failure"), code.indexOf("def explain_failure") + 1500)
        .matchAll(/return "([^"]+)"/g),
      ...code
        .slice(code.indexOf("def _read_scanned_pages"), code.indexOf("def _page_image"))
        .matchAll(/return f?"([^"]+)"/g),
    ].map(([, text]) => text.replace(/\{[^}]+\}/g, "7"));
    expect(reasons.length).toBeGreaterThan(12);
    for (const reason of reasons) {
      // The content check runs while the file is sent, so it has an error code.
      if (/not a valid|once unpacked/.test(reason)) continue;
      expect(savedText(loud, reason), reason).toMatch(/^!/);
    }
  });

  it.each([
    "This PDF has 312 pages. The limit is 200.",
    "1 file",
    "12 top-level sections",
    "8 passages in 2 files",
    "1 passage in 1 file",
    "6 passages in rent and pets.pdf and notes.docx",
    "notes.docx is not ready yet.",
    "This presentation has 312 slides. The limit is 200.",
    "Search covers the first 100 of 300 rows. Totals use all of them.",
    "Only the first 49 rows of this file were read. It has more.",
    "Sum of Rent: now: ₹36,75,075 from 300 rows",
    "Rent: 2 results from 3 rows",
    "There is no column called Price. These are there: Tenant, Rent.",
    "I couldn't find this in your files.",
  ])("says %j the same way in English", (sentence) => {
    expect(savedText(words, sentence)).toBe(sentence);
  });

  it("leaves other words alone", () => {
    for (const text of ["I prefer short answers", "The rent is due. [S1]"]) {
      expect(savedText(loud, text)).toBe(text);
      expect(answerText(loud, text)).toBe(text);
    }
  });
});

describe("the fixed replies", () => {
  it("are translated at the start of an answer, and what follows stays", () => {
    const missing = "I couldn't find this in your files.";
    expect(answerText(loud, missing)).toBe(`!${missing}`);
    expect(answerText(loud, `${missing} This project has no files yet.`)).toBe(
      `!${missing} !This project has no files yet.`,
    );
    expect(answerText(loud, `${missing} The lease only covers pets.`)).toBe(
      `!${missing} The lease only covers pets.`,
    );
    expect(answerText(loud, `Sorry. ${missing}`)).toBe(`Sorry. ${missing}`);
  });

  it("wait until they are complete", () => {
    expect(isStartOfFixedReply("I couldn't fi")).toBe(true);
    expect(isStartOfFixedReply("I couldn't find this in your files.")).toBe(false);
    expect(isStartOfFixedReply("I would")).toBe(false);
  });
});

describe("errors", () => {
  it("are said from their code and values", () => {
    const limit = new ApiError(409, "too_many_files", "from the API", { limit: 20 });
    expect(errorText(words, limit)).toBe("You can keep 20 files. Delete one first.");
    const file = new ApiError(404, "not_found", "File not found", { what: "file" });
    expect(errorText(words, file)).toBe("This file was not found.");
  });

  it("stay in English when the code is new or a value is missing", () => {
    expect(errorText(words, new ApiError(400, "brand_new", "Something new."))).toBe(
      "Something new.",
    );
    expect(errorText(words, new ApiError(429, "rate_limited", "Slow down."))).toBe("Slow down.");
    expect(errorText(words, new Error("Odd."))).toBe("Odd.");
  });
});

it("puts no space after the wide marks of Chinese and Japanese", () => {
  expect(["Yes.", "是。", "はい、", "“Yes”", ""].map(gapAfter)).toEqual([" ", "", "", " ", ""]);
});
