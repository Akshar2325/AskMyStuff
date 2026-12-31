// @vitest-environment node
import { readFileSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { beforeAll, describe, expect, it } from "vitest";
import { readPage } from "@/lib/pdf";
import {
  findEvidence,
  marksOn,
  nextMarked,
  pagesOf,
  readLetters,
  type PageText,
  type TextRun,
} from "@/lib/pdf-marks";

const SIZE = 10;
/** A page of 200 by 400 with one run for each line, 5 wide for each letter, like a typewriter. */
function typed(lines: (string | Partial<TextRun>)[], page = 1, turn = [1, 0, 0, -1, 0, 400]) {
  const runs = lines.map((line, index) => {
    const str = typeof line === "string" ? line : line.str!;
    return {
      str,
      dir: "ltr",
      transform: [SIZE, 0, 0, SIZE, 20, 380 - index * 12],
      width: str.length * 5,
      height: SIZE,
      fontName: "f",
      hasEOL: true,
      ...(typeof line === "string" ? {} : line),
    };
  });
  const styles = { f: { ascent: 0.8, descent: -0.2, vertical: false, fontFamily: "serif" } };
  return { page, runs, styles, sheet: { transform: turn, width: 200, height: 400 } } as PageText;
}

function search(pages: PageText[], quotes: string[], passage: string | null = null) {
  const letters = readLetters(pages);
  const found = findEvidence(letters, quotes, passage);
  return {
    kind: found.kind,
    texts: found.spans.map(({ from, to }) => letters.text.slice(from, to)),
    pages: pagesOf(letters, pages, found.spans),
    marks: pages.map((page, index) => marksOn(page, index, letters, found)),
  };
}

describe("finding a quote", () => {
  it("ignores spaces, line ends, hyphens, ligatures, quote marks and accents", () => {
    const page = typed(["The of\uFB01cer re-", "turns the “depo sit”", "at the cafe\u0301."]);
    const { kind, texts } = search([page], ['The officer returns the "deposit" at the café.']);
    expect(kind).toBe("line");
    expect(texts).toEqual(["theofficerreturnsthedepositatthecafe"]);
  });

  it("works in Hindi, Gujarati and Chinese", () => {
    const page = typed(["देर होने पर ३५ रुप", "ये लगते हैं।", "ભાડું દર મહિને", "押金在租约结束后退还。"]);
    expect(search([page], ["देर होने पर ३५ रुपये लगते हैं।"]).marks[0]).toHaveLength(2);
    expect(search([page], ["ભાડું દર મહિને"]).kind).toBe("line");
    expect(search([page], ["押金在租约结束后退还。"]).kind).toBe("line");
  });

  it("goes on over a page break", () => {
    const pages = [typed(["Pay the rent on the"], 3), typed(["first day of the month."], 4)];
    const { pages: on, marks } = search(pages, ["Pay the rent on the first day of the month."]);
    expect(on).toEqual([3, 4]);
    expect(marks.map((page) => page.length)).toEqual([1, 1]);
  });

  it("takes the one inside the cited passage if a sentence is there twice", () => {
    const page = typed(["Pets", "This is not allowed.", "Smoking indoors", "This is not allowed."]);
    const { marks } = search(
      [page],
      ["This is not allowed."],
      "Smoking indoors\n\nThis is not allowed.",
    );
    expect(marks[0]).toHaveLength(1);
    expect(marks[0][0].top).toBeGreaterThan(10);
  });

  it("does not find a short quote inside a longer word or number", () => {
    const page = typed(["Room 1350 is free", "A fee of 35 applies"]);
    expect(search([page], ["35"]).marks[0][0].top).toBe(6);
    expect(search([typed(["Room 1350 is free"])], ["35"]).kind).toBe("none");
  });

  it("finds a text in which the reader got a few letters wrong", () => {
    const page = typed([
      "Intro words here.",
      "The lan\u0000lord must return the depos\u0000t soon.",
      "End.",
    ]);
    const { kind, texts } = search([page], ["The landlord must return the deposit soon."]);
    expect(kind).toBe("line");
    expect(texts[0]).toMatch(/^the.*soon$/);
  });

  it("marks nothing for a text that is not there", () => {
    const page = typed(["The landlord must return the deposit within 21 days of the end."]);
    expect(
      search([page], ["The tenant may keep one cat or one small dog with permission."]),
    ).toEqual({ kind: "none", texts: [], pages: [], marks: [[]] });
    expect(search([typed([])], ["Anything at all on a scanned page."]).kind).toBe("none");
  });
});

it("offers every marked page in turn", () => {
  expect([113, 114, 120].map((page) => nextMarked([113, 114, 120], page))).toEqual([114, 120, 113]);
  // From a page without a mark it goes on, or back to the first one after the last.
  expect(nextMarked([113, 114, 120], 116)).toBe(120);
  expect(nextMarked([113, 114, 120], 130)).toBe(113);
  expect(nextMarked([113], 113)).toBeUndefined();
});

describe("the whole passage", () => {
  const page = typed(["Deposit", "The tenant pays one month.", "It comes back later.", "Pets"]);
  const passage = "The tenant pays one month.\n\nIt comes back later.\n\nPage 1";

  it("is one block when there is no quote, or when the quote is not on the page", () => {
    for (const quotes of [[], ["A completely different sentence about something else."]]) {
      const { kind, marks } = search([page], quotes, passage);
      expect(kind).toBe("passage");
      expect(marks[0]).toHaveLength(1);
      expect(marks[0][0]).toMatchObject({ left: 10, width: 65, height: 5.5 });
    }
  });

  it("is a block for each column", () => {
    const right = { transform: [SIZE, 0, 0, SIZE, 120, 380] };
    const columns = typed(["Left column one", "and its end", { str: "right column", ...right }]);
    const { marks } = search([columns], [], "Left column one and its end right column");
    expect(marks[0]).toHaveLength(2);
  });
});

describe("placing a mark", () => {
  it("covers a part of a line, with the full stop", () => {
    const { marks } = search([typed(["One two. Three four."])], ["Three four."]);
    expect(marks[0][0]).toMatchObject({ left: 32.5, top: 3, height: 2.5, angle: 0 });
    expect(marks[0][0].width).toBeCloseTo(27.5);
  });

  it("joins the pieces of one line and starts a new mark for the next", () => {
    const next = { transform: [SIZE, 0, 0, SIZE, 60, 380] };
    const page = typed([{ str: "One two", hasEOL: false }, { str: "three", ...next }, "four."]);
    page.runs[2].transform = [SIZE, 0, 0, SIZE, 20, 368];
    expect(search([page], ["One two three four."]).marks[0]).toHaveLength(2);
  });

  it("follows a page that is turned, and text that runs from right to left", () => {
    // Turned a quarter to the right: what was at the left is now at the top.
    const turned = typed(["One two"], 1, [0, 1, 1, 0, 0, 0]);
    turned.sheet = { ...turned.sheet, width: 400, height: 200 };
    const [mark] = search([turned], ["One two"]).marks[0];
    expect(mark.angle).toBe(90);
    expect(mark.top).toBeCloseTo(10);
    const hebrew = typed([{ str: "אחת שתיים", dir: "rtl" }]);
    const [first] = search([hebrew], ["אחת"]).marks[0];
    expect(first.left).toBeCloseTo(((20 + 6 * 5) / 200) * 100);
  });

  it("survives a font that reports no size", () => {
    const page = typed(["One two"]);
    page.styles = { f: { ascent: NaN, descent: 0, vertical: false, fontFamily: "serif" } };
    expect(search([page], ["One two"]).marks[0][0].height).toBeCloseTo(2.5);
  });
});

describe("the sample lease", () => {
  let pages: PageText[];
  beforeAll(async () => {
    const data = new Uint8Array(readFileSync("public/samples/rental-agreement.pdf"));
    const pdf = await getDocument({ data, verbosity: 0 }).promise;
    pages = [await readPage(pdf, 1), await readPage(pdf, 2)];
  });

  it("has the line of the deposit where it is printed", () => {
    const { marks, pages: on } = search(pages, [
      "The landlord must return the deposit within 21 days of the end of the tenancy, with a written list of any deductions.",
    ]);
    expect(on).toEqual([1]);
    expect(marks[0]).toHaveLength(2);
    expect(marks[0][0].left).toBeCloseTo(11.9, 1);
    expect(marks[0][0].top).toBeCloseTo(63.4, 0);
  });
});
