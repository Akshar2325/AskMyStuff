import type { Citation } from "./types";

const MARKER = /[ \t]?\[(S\d+(?:\s*[,;]\s*S\d+)*)\]/g;
/** A marker still being typed at the end of a stream, such as "[S1, S". */
const UNFINISHED = /[ \t]?\[(?:S[\dS,; ]*)?$/;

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
      .match(/S\d+/g)!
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

/** "Page 2, 4. Deposit" or just the section when the file has no pages. */
export function citationPlace(source: {
  page_start: number | null;
  page_end: number | null;
  section: string | null;
}): string {
  const { page_start: from, page_end: to } = source;
  const page = from ? (to && to !== from ? `Pages ${from} to ${to}` : `Page ${from}`) : null;
  return [page, source.section?.split(" > ").at(-1)].filter(Boolean).join(", ");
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
