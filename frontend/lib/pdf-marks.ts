/** Finds words from a file on the pages of its PDF. Pure, so it is tested without a browser.
 *
 * The API reads a PDF with pdfium and the browser draws it with pdf.js. The two disagree about
 * spaces, line ends, hyphens, ligatures and accents. So only letters and digits are compared, and
 * each one remembers which piece of text on the page it came from.
 */

/** A piece of text on a page, as pdf.js reports it: usually one line, or a part of one. */
export type TextRun = {
  str: string;
  dir: string;
  transform: number[];
  width: number;
  height: number;
  fontName: string;
  hasEOL: boolean;
};
export type TextStyle = { ascent: number; descent: number; vertical: boolean; fontFamily: string };
/** The page at its own size. `transform` leads from its text to the screen, with y going down, and
 *  contains the rotation of the page. */
export type Sheet = { transform: number[]; width: number; height: number };
export type PageText = {
  page: number;
  sheet: Sheet;
  runs: TextRun[];
  styles: Record<string, TextStyle>;
};

/** A stretch of the letters in `Letters`. */
export type Span = { from: number; to: number };
export type Letters = {
  text: string;
  /** For each letter: the index of its page, of its run, and its place in the run. */
  spots: { page: number; run: number; at: number }[];
  /** True for a letter that starts a word. */
  starts: boolean[];
};

/** Position in percent of the page, so a mark stays in place at any zoom. */
export type Mark = { left: number; top: number; width: number; height: number; angle: number };

const LETTER = /[\p{L}\p{N}]/u;
/** Scripts without spaces: every sign counts as a word. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
/** Shorter than this, a text is only trusted where whole words begin and end. */
const SHORT = 16;
/** A text that is not on the page letter by letter is compared in pieces of three letters, which
 *  works in every script. This share of them must agree. */
const PIECE = 3;
const ENOUGH = 0.7;

/** Accents and vowel signs are left out: the two readers put them in a different order. */
function letters(text: string): { letter: string; at: number; starts: boolean }[] {
  const found = [];
  let at = 0;
  let gap = true;
  for (const char of text) {
    const parts = char.normalize("NFKD").toLowerCase();
    if (LETTER.test(parts)) {
      for (const part of parts) {
        if (!LETTER.test(part)) continue;
        for (const letter of part.split("")) {
          found.push({ letter, at, starts: gap || UNSPACED.test(part) });
          gap = false;
        }
      }
    } else if (!/\p{M}/u.test(char)) gap = true;
    at += char.length;
  }
  return found;
}

const squeeze = (text: string) =>
  letters(text)
    .map(({ letter }) => letter)
    .join("");

export function readLetters(pages: PageText[]): Letters {
  const all: Letters = { text: "", spots: [], starts: [] };
  const parts: string[] = [];
  let gap = true;
  pages.forEach(({ runs }, page) => {
    runs.forEach(({ str, hasEOL }, run) => {
      letters(str).forEach(({ letter, at, starts }, index) => {
        parts.push(letter);
        all.spots.push({ page, run, at });
        // One word can be cut into several runs, so the start of a run is not always a new word.
        all.starts.push(index === 0 ? gap || at > 0 : starts);
      });
      gap = hasEOL || (str === "" ? gap : /[^\p{L}\p{N}\p{M}]$/u.test(str));
    });
    gap = true;
  });
  all.text = parts.join("");
  return all;
}

/** Where a text stands, letter by letter. If it is there more than once, the place nearest to
 *  `near` wins, which is where the cited passage is. */
function findExact(page: Letters, wanted: string, near: Span | null): Span | null {
  if (!wanted) return null;
  let best: Span | null = null;
  let distance = Infinity;
  for (
    let from = page.text.indexOf(wanted);
    from >= 0;
    from = page.text.indexOf(wanted, from + 1)
  ) {
    const to = from + wanted.length;
    const whole = page.starts[from] && (to === page.text.length || page.starts[to]);
    if (wanted.length < SHORT && !whole) continue;
    const away = near ? Math.max(near.from - from, to - near.to, 0) : from;
    if (away < distance) [best, distance] = [{ from, to }, away];
  }
  return best;
}

const piecesOf = (text: string) =>
  Array.from({ length: Math.max(text.length - PIECE + 1, 0) }, (_, i) => text.slice(i, i + PIECE));

/** The stretch of the page that is most like a text, if it is like it enough. Some fonts do not say
 *  which letter a sign stands for, and then the two readers differ in a few letters. */
function findSimilar(page: Letters, wanted: string, near: Span | null): Span | null {
  // A scan has no letters at all.
  if (wanted.length < SHORT || page.text.length < SHORT) return null;
  const pieces = piecesOf(page.text);
  const size = Math.min(wanted.length - PIECE + 1, pieces.length);
  /** How often each piece of the text has not been seen in the window yet. */
  const missing = new Map<string, number>();
  for (const piece of piecesOf(wanted)) missing.set(piece, (missing.get(piece) ?? 0) + 1);

  let shared = 0;
  let best = { start: 0, shared: 0, away: Infinity };
  // A window as long as the text moves over the page.
  for (let end = 0; end < pieces.length; end++) {
    const entering = missing.get(pieces[end]);
    if (entering !== undefined) {
      if (entering > 0) shared++;
      missing.set(pieces[end], entering - 1);
    }
    const start = end - size + 1;
    if (start < 0) continue;
    const away = near ? Math.max(near.from - start, end - near.to, 0) : start;
    if (shared > best.shared || (shared === best.shared && away < best.away))
      best = { start, shared, away };
    const leaving = missing.get(pieces[start]);
    if (leaving !== undefined) {
      if (leaving >= 0) shared--;
      missing.set(pieces[start], leaving + 1);
    }
  }
  if (best.shared / size < ENOUGH) return null;
  // Without what the window has of the neighbours, but with whole words at both ends.
  let from = best.start;
  let to = best.start + size - 1;
  const known = (at: number) => missing.has(pieces[at]);
  // Two in a row, because one piece alone can also be in a neighbouring word.
  while (from < to && !(known(from) && known(from + 1))) from++;
  while (to > from && !(known(to) && known(to - 1))) to--;
  to += PIECE;
  while (from > 0 && !page.starts[from]) from--;
  while (to < page.text.length && !page.starts[to]) to++;
  return { from, to };
}

function find(page: Letters, text: string, near: Span | null): Span | null {
  const wanted = squeeze(text);
  return findExact(page, wanted, near) ?? findSimilar(page, wanted, near);
}

export type Found = {
  /** "line": the quoted sentences. "passage": the whole passage. "none": neither is there. */
  kind: "line" | "passage" | "none";
  spans: Span[];
};

/** The quoted sentences on the page, or else the whole passage. */
export function findEvidence(page: Letters, quotes: string[], passage: string | null): Found {
  const texts = (passage ?? "")
    .split(/\n+/)
    .filter((text) => squeeze(text) && !/^\s*(?:page\s*)?\d+\s*$/i.test(text));
  // A short paragraph can be on the page more than once, so the whole or the longest one leads.
  const longest = texts.reduce((a, b) => (b.length > a.length ? b : a), "");
  const lead = findExact(page, squeeze(texts.join("")), null) ?? find(page, longest, null);
  const paragraphs = texts.map((text) => find(page, text, lead)).filter((span) => span !== null);
  const near = paragraphs.length
    ? {
        from: Math.min(...paragraphs.map(({ from }) => from)),
        to: Math.max(...paragraphs.map(({ to }) => to)),
      }
    : null;
  const lines = quotes.map((quote) => find(page, quote, near)).filter((span) => span !== null);
  if (lines.length) return { kind: "line", spans: lines };
  return paragraphs.length ? { kind: "passage", spans: paragraphs } : { kind: "none", spans: [] };
}

/** Which pages the spans are on, in order. */
export function pagesOf(letters: Letters, pages: PageText[], spans: Span[]): number[] {
  const found = new Set<number>();
  for (const { from, to } of spans) {
    for (let i = from; i < to; i++) found.add(pages[letters.spots[i].page].page);
  }
  return [...found].sort((a, b) => a - b);
}

/** How wide a text is in a font, in any unit. */
export type Measure = (text: string, fontName: string) => number;

/** The marked page to offer next. After the last one it is the first again. */
export const nextMarked = (marked: number[], page: number): number | undefined =>
  marked.find((other) => other > page) ?? marked.find((other) => other !== page);

type Box = { along: number; across: number; length: number; height: number; angle: number };

/** One box for each piece of a line. `along` runs with the text and `across` from line to line. */
function boxOf(
  run: TextRun,
  style: TextStyle,
  sheet: Sheet,
  from: number,
  to: number,
  measure: Measure,
): Box {
  const [a, b, c, d, e, f] = multiply(sheet.transform, run.transform);
  const angle = Math.atan2(b, a) + (style?.vertical ? Math.PI / 2 : 0);
  const size = Math.hypot(c, d);
  // Broken fonts report nonsense here.
  const ascent = style?.ascent > 0.4 && style.ascent < 1.3 ? style.ascent : 0.8;
  const descent = style?.descent < 0 && style.descent > -0.6 ? style.descent : -0.2;
  const zoom = Math.hypot(sheet.transform[0], sheet.transform[1]);
  const length = (style?.vertical ? run.height : run.width) * zoom;

  const whole = measure(run.str, run.fontName) || 1;
  let start = from === 0 ? 0 : measure(run.str.slice(0, from), run.fontName) / whole;
  let end = to >= run.str.length ? 1 : measure(run.str.slice(0, to), run.fontName) / whole;
  if (run.dir === "rtl") [start, end] = [1 - end, 1 - start];
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return {
    along: e * cos + f * sin + length * start,
    across: f * cos - e * sin - size * ascent,
    length: length * (end - start),
    height: size * (ascent - descent),
    angle,
  };
}

function multiply(m: number[], n: number[]): number[] {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

const union = (a: Box, b: Box): Box => {
  const along = Math.min(a.along, b.along);
  const across = Math.min(a.across, b.across);
  return {
    along,
    across,
    length: Math.max(a.along + a.length, b.along + b.length) - along,
    height: Math.max(a.across + a.height, b.across + b.height) - across,
    angle: a.angle,
  };
};

const sameWay = (a: Box, b: Box) => Math.abs(a.angle - b.angle) < 0.02;
const sameLine = (a: Box, b: Box) => {
  const height = Math.max(a.height, b.height);
  const gap = Math.max(b.along - (a.along + a.length), a.along - (b.along + b.length));
  const middle = Math.abs(a.across + a.height / 2 - (b.across + b.height / 2));
  return sameWay(a, b) && middle < height * 0.5 && gap < height * 3;
};
/** The next line or paragraph of the same column. */
const below = (block: Box, last: Box, line: Box) =>
  sameWay(last, line) &&
  line.across + line.height / 2 > last.across + last.height / 2 &&
  line.across - (last.across + last.height) < last.height * 2.5 &&
  line.along < block.along + block.length &&
  block.along < line.along + line.length;

/** Where to draw on one page: a stroke over each line, or one block for a whole passage. */
export function marksOn(
  page: PageText,
  index: number,
  all: Letters,
  { kind, spans }: Found,
  measure: Measure = (text) => text.length,
): Mark[] {
  const lines: Box[] = [];
  for (const { from, to } of spans) {
    let line: Box | null = null;
    for (let i = from; i < to;) {
      const { page: on, run } = all.spots[i];
      let last = i;
      while (last + 1 < to && all.spots[last + 1].page === on && all.spots[last + 1].run === run)
        last++;
      if (on === index) {
        const text = page.runs[run].str;
        const box = boxOf(
          page.runs[run],
          page.styles[page.runs[run].fontName],
          page.sheet,
          all.spots[i].at,
          endOf(text, all.spots[last].at, last + 1 === to),
          measure,
        );
        if (line && sameLine(line, box)) line = lines[lines.length - 1] = union(line, box);
        else lines.push((line = box));
      }
      i = last + 1;
    }
  }
  if (kind !== "passage") return lines.map((box) => markOf(box, page.sheet));
  const blocks: Box[] = [];
  lines.forEach((line, i) => {
    const block = blocks.at(-1);
    if (block && (sameLine(lines[i - 1], line) || below(block, lines[i - 1], line)))
      blocks[blocks.length - 1] = union(block, line);
    else blocks.push(line);
  });
  return blocks.map((box) => markOf(box, page.sheet));
}

/** Up to the end of the letter, with its vowel signs and the full stop or bracket behind it. */
function endOf(text: string, at: number, last: boolean): number {
  const rest = text.slice(at);
  const letter = /^.\p{M}*/u.exec(rest)?.[0].length ?? 1;
  const after = last ? /^[\p{P}\p{S}]*/u.exec(rest.slice(letter))![0].length : rest.length;
  return at + letter + after;
}

function markOf({ along, across, length, height, angle }: Box, sheet: Sheet): Mark {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return {
    left: ((along * cos - across * sin) / sheet.width) * 100,
    top: ((along * sin + across * cos) / sheet.height) * 100,
    width: (length / sheet.width) * 100,
    height: (height / sheet.height) * 100,
    angle: (angle * 180) / Math.PI,
  };
}
