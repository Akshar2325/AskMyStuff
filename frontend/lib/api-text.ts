import { gapAfter } from "@/components/marketing/line-breaks";
import { type MessageKeys, type Messages, type NestedKeyOf, useTranslations } from "next-intl";
import type { AllWords } from "@/i18n/messages";
import { ApiError } from "./api";

const NOT_FOUND = "I couldn't find this in your files.";
const OFF_TOPIC = "I can only help with what is in your files. Ask me something about them.";

type Key = MessageKeys<Messages, NestedKeyOf<Messages>>;
type Values = Record<string, string | number>;
/** Says any text. The keys here come from tables, so TypeScript cannot match them to their values. */
const say = (t: AllWords, key: Key, values?: Values) =>
  (t as unknown as (key: Key, values?: Values) => string)(key, values);

/**
 * Sentences that the API stores in English with an answer, a file or a step, so they have no error
 * code. The names are for the values in them. tests/api-text.test.ts compares them with the API.
 */
export const SAVED: [text: string | RegExp, key: Key, ...values: string[]][] = [
  [NOT_FOUND, "saved.notFound"],
  [OFF_TOPIC, "saved.offTopic"],
  ["This project has no files yet.", "saved.noFilesInProject"],
  ["You have not uploaded any files yet.", "saved.noFiles"],
  ["Your files are still being processed.", "saved.stillProcessing"],
  // Why there is no answer
  ["This answer took too long. Try again.", "saved.tookTooLong"],
  ["Something went wrong while writing this answer.", "saved.wentWrong"],
  ["Something went wrong while writing this answer. Try again.", "saved.wentWrongRetry"],
  ["The free AI quota is used up for now. Wait a minute and try again.", "saved.quotaUsed"],
  [
    "The AI provider rejected the API key. Check GEMINI_API_KEY in your .env file.",
    "saved.keyRejected",
  ],
  ["The AI provider is not responding. Try again in a minute.", "saved.providerSilent"],
  ["This answer was stopped before it began.", "saved.stopped"],
  ["This answer came back empty. Try again.", "saved.cameBackEmpty"],
  // What is wrong with a file
  ["This file took too long to read. Try a smaller one.", "saved.fileTookTooLong"],
  ["There is no text in this file.", "saved.fileNoText"],
  [
    "This file could not be processed after 3 tries. Retry, or upload it again.",
    "saved.fileFailed",
  ],
  ["This PDF is password protected. Remove the password and upload it again.", "saved.pdfLocked"],
  ["This PDF is damaged and cannot be opened.", "saved.pdfDamaged"],
  [/^This PDF has (\d+) pages\. The limit is (\d+)\.$/, "saved.pdfTooLong", "pages", "limit"],
  ["This PDF is made of scanned images. Reading scans needs a Gemini API key.", "saved.pdfScanned"],
  ["This Word file is damaged and cannot be opened.", "saved.wordDamaged"],
  ["This file is password protected. Remove the password and upload it again.", "saved.fileLocked"],
  ["This Excel file is damaged and cannot be opened.", "saved.excelDamaged"],
  ["This table is damaged and cannot be read.", "saved.tableDamaged"],
  ["This PowerPoint file is damaged and cannot be opened.", "saved.slidesDamaged"],
  [
    /^This presentation has (\d+) slides\. The limit is (\d+)\.$/,
    "saved.slidesTooLong",
    "slides",
    "limit",
  ],
  ["This picture is damaged and cannot be opened.", "saved.pictureDamaged"],
  [
    "This picture has too many pixels. Save a smaller copy and upload that.",
    "saved.pictureTooLarge",
  ],
  ["Reading photos needs a Gemini API key.", "saved.photoNeedsKey"],
  ["This photo could not be read right now. Process it again later.", "saved.photoUnread"],
  [
    "Some formulas in this file have no saved result, so those cells are empty here. Open it in Excel, save it, and upload it again.",
    "saved.formulasEmpty",
  ],
  [
    /^Only the first (\d+) rows of this file were read\. It has more\.$/,
    "saved.rowsLeftOut",
    "count",
  ],
  [
    /^Search covers the first (\d+) of (\d+) rows\. Totals use all of them\.$/,
    "saved.rowsNotSearched",
    "count",
    "total",
  ],
  [/^(\d+) page\(s\) with no text were skipped\.$/, "saved.pagesSkipped", "count"],
  [/^(\d+) scanned page\(s\) could not be read\.$/, "saved.scansUnread", "count"],
  // What a step found
  [/^(\d+) files?$/, "saved.stepFiles", "count"],
  [/^(\d+) top-level sections?$/, "saved.stepSections", "count"],
  [/^(\d+) passages?$/, "saved.stepPassages", "count"],
  [/^(\d+) key passages?$/, "saved.stepKeyPassages", "count"],
  [/^(\d+) passages? in (\d+) files?$/, "saved.stepPassagesIn", "passages", "files"],
  [
    /^(\d+) passages? in (.+\.\w+) and (.+)$/,
    "saved.stepPassagesInBoth",
    "count",
    "first",
    "second",
  ],
  ["No passages", "saved.stepNoPassages"],
  [/^Sum of (.+): (.+) from (\d+) rows$/, "saved.stepSum", "column", "value", "count"],
  [/^Average of (.+): (.+) from (\d+) rows$/, "saved.stepAverage", "column", "value", "count"],
  [/^Lowest of (.+): (.+) from (\d+) rows$/, "saved.stepLowest", "column", "value", "count"],
  [/^Highest of (.+): (.+) from (\d+) rows$/, "saved.stepHighest", "column", "value", "count"],
  [/^Count of (.+): (.+) from (\d+) rows$/, "saved.stepCount", "column", "value", "count"],
  [/^(.+): (\d+) results from (\d+) rows$/, "saved.stepGroups", "column", "results", "count"],
  ["No row fits", "saved.stepNoRows"],
  [/^(.+) is not a table\.$/, "appErrors.no_table", "name"],
  [
    /^There is no sheet called (.*)\. These are there: (.+)\.$/,
    "appErrors.no_sheet",
    "name",
    "names",
  ],
  [
    /^There is no column called (.*)\. These are there: (.+)\.$/,
    "appErrors.no_column",
    "name",
    "names",
  ],
  ["Tool limit reached", "saved.stepLimit"],
  ["Timed out", "saved.stepTimedOut"],
  ["Failed", "saved.stepFailed"],
  [/^(.+) is not ready yet\.$/, "appErrors.not_ready", "name"],
  [/^(.+) has no text on those pages\.$/, "appErrors.no_pages", "name"],
  ["This file is not part of this chat.", "appErrors.out_of_scope"],
  ["This diagram could not be drawn.", "appErrors.bad_diagram"],
  ["This file could not be made.", "appErrors.bad_made_file"],
  ["These numbers could not be confirmed.", "appErrors.bad_calculation"],
  ["Memory is turned off. You can turn it on in Memory.", "appErrors.memory_off"],
  [/^(\d+) lines?$/, "saved.stepLines", "count"],
  ["Memory is full. Delete something first.", "appErrors.memory_full"],
  ["Passwords, keys, card numbers and ID numbers are never saved.", "appErrors.sensitive"],
  ["Only what you wrote yourself can be saved to memory.", "appErrors.not_your_words"],
  ["Nothing in memory is deleted after a file was opened.", "appErrors.memory_after_file"],
];

/** A stored sentence in the language of the page. Anything else stays as it is. */
export function savedText(t: AllWords, text: string): string {
  for (const [known, key, ...names] of SAVED) {
    if (known === text) return say(t, key);
    const found = typeof known === "string" ? null : known.exec(text);
    if (!found) continue;
    const value = (part: string) => (/^\d+$/.test(part) ? Number(part) : part);
    return say(
      t,
      key,
      Object.fromEntries(names.map((name, index) => [name, value(found[index + 1])])),
    );
  }
  return text;
}

/**
 * An answer, with the two fixed replies in the language of the page. The API keeps them in English,
 * because it compares them word for word.
 */
export function answerText(t: AllWords, text: string): string {
  const fixed = [NOT_FOUND, OFF_TOPIC].find((sentence) => text.startsWith(sentence));
  if (!fixed) return text;
  const rest = text.slice(fixed.length).trim();
  const said = savedText(t, fixed);
  return rest ? said + gapAfter(said) + savedText(t, rest) : said;
}

/** True while a fixed reply is being typed. Showing it would mean English first, then a swap. */
export const isStartOfFixedReply = (text: string) =>
  [NOT_FOUND, OFF_TOPIC].some((sentence) => sentence !== text && sentence.startsWith(text));

/** Placeholders of a message: "{limit, number}" needs a value called limit. */
const NEEDS = /\{\s*(\w+)\s*[,}]/g;

/** "errors" are for everyone, "appErrors" only for people who are signed in. */
export function errorText(t: AllWords, error: Error): string {
  if (error instanceof ApiError) {
    const key = [`errors.${error.code}`, `appErrors.${error.code}`].find((key) =>
      t.has(key as Key),
    ) as Key | undefined;
    if (key) {
      const needed = [...String(t.raw(key)).matchAll(NEEDS)].map((match) => match[1]);
      if (needed.every((name) => name in error.values)) return say(t, key, error.values);
    }
  }
  return savedText(t, error.message);
}

/** Turns an error into words for the person who sees it. */
export function useErrorText() {
  const t = useTranslations();
  return (error: Error) => errorText(t, error);
}
