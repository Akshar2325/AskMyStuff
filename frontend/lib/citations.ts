import type { WordsOf } from "@/i18n/messages";
import { kindOf } from "./files";
import type { Citation } from "./types";

/** The same as MARKER in backend/app/agent/grounding.py. A word next to the ids does not count. */
const MARKER = /[ \t]?\[((?:[^[\],;\n]{1,24}[,;]\s*)*S\d+(?:\s*[,;][^[\],;\n]{1,24})*)\](?!\()/g;
/** A marker still being typed at the end of a stream, such as "[S1, S". */
const UNFINISHED = /[ \t]?\[(?:S(?:\d[^[\]\n]{0,60})?)?$/;

/**
 * Turn [S1] markers into links the Markdown renderer shows as citation chips. While the answer
 * is streaming there is no checked citation list yet, so chips are numbered in order. Afterwards
 * any marker the server did not confirm is removed.
 */
export function linkCitations(
  text: string,
  citations: Pick<Citation, "id" | "number">[] | null,
): string {
  const order = new Map<string, number>();
  citations?.forEach((citation) => order.set(citation.id, citation.number));
  const linked = text.replace(MARKER, (_, ids: string) =>
    ids
      .match(/\bS\d+\b/g)!
      .map((id) => {
        if (!order.has(id)) {
          if (citations) return "";
          order.set(id, order.size + 1);
        }
        return `[${order.get(id)}](#cite-${id})`;
      })
      .join(""),
  );
  return citations ? linked : linked.replace(UNFINISHED, "");
}

export function plainText(text: string): string {
  return text.replace(MARKER, "");
}

/** What backend/app/ingestion/tables.py writes for some rows of a sheet: "Rent, rows 12-20". */
const ROWS = /^(?:(.+), )?rows? (\d+)(?:-(\d+))?$/;

/** "Page 2, 4. Deposit" or just the section when the file has no pages. */
export function citationPlace(
  t: WordsOf<"chat.source">,
  source: {
    page_start: number | null;
    page_end: number | null;
    section: string | null;
    document_name?: string;
  },
): string {
  const { page_start: from, page_end: to } = source;
  const section = source.section?.split(" > ").at(-1) ?? "";
  if (!from) {
    const [, sheet, first, last] = (kindOf(source.document_name ?? "") === "table" &&
      ROWS.exec(section)) || [null];
    if (!first) return section;
    const rows = last ? t("rows", { from: first, to: last }) : t("row", { row: first });
    return sheet ? t("sheetAndRows", { sheet, rows }) : rows;
  }
  const slides = kindOf(source.document_name ?? "") === "slides";
  const page =
    to && to !== from
      ? t(slides ? "slides" : "pages", { from, to })
      : t(slides ? "slide" : "page", { page: from });
  return section ? t("pageAndSection", { page, section }) : page;
}

export type Piece = { text: string; marked: boolean };

/** Cut a passage into marked and unmarked pieces so the quoted sentences can be highlighted. */
export function markQuotes(content: string, quotes: string[]): Piece[] {
  const ranges = quotes
    .map((quote) => {
      const start = content.indexOf(quote);
      return { start, end: start + quote.length };
    })
    .filter(({ start, end }) => start >= 0 && end > start)
    .sort((a, b) => a.start - b.start);
  const pieces: Piece[] = [];
  let position = 0;
  for (const { start, end } of ranges) {
    if (end <= position) continue;
    const from = Math.max(start, position);
    if (from > position) pieces.push({ text: content.slice(position, from), marked: false });
    pieces.push({ text: content.slice(from, end), marked: true });
    position = end;
  }
  if (position < content.length) pieces.push({ text: content.slice(position), marked: false });
  return pieces;
}

/** How many sources stand under an answer before the rest goes into a box. */
export const SHOWN_SOURCES = 3;
