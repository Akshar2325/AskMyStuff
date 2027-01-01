import { describe, expect, it } from "vitest";
import { citationPlace, linkCitations, markQuotes, plainText } from "@/lib/citations";
import type { Citation } from "@/lib/types";
import { source } from "./words";

const cite = (id: string, number: number) => ({ id, number }) as Citation;

describe("linkCitations", () => {
  it("uses the numbers the server confirmed and drops the rest", () => {
    expect(linkCitations("Rent is due. [S4] Pets. [S9]", [cite("S4", 1)])).toBe(
      "Rent is due.[1](#cite-S4) Pets.",
    );
  });
  it("splits a marker that holds several sources", () => {
    expect(linkCitations("Yes [S1, S2]", [cite("S1", 1), cite("S2", 2)])).toBe(
      "Yes[1](#cite-S1)[2](#cite-S2)",
    );
  });
  it("reads the ids next to a word, and never shows the marker", () => {
    expect(linkCitations("A guide [S1, summary].", [cite("S1", 1)])).toBe("A guide[1](#cite-S1).");
    // An answer from before the API knew this has no sources.
    expect(linkCitations("A guide [S2, S3, summary].", [])).toBe("A guide.");
    expect(linkCitations("Sizes [S, M, L].", [])).toBe("Sizes [S, M, L].");
    expect(linkCitations("A guide [S1, summ", null)).toBe("A guide");
  });
  it("numbers in order and hides a half-typed marker while streaming", () => {
    expect(linkCitations("One [S7] two [S", null)).toBe("One[1](#cite-S7) two");
  });
});

it("copies an answer without markers", () => {
  expect(plainText("Rent is due. [S1]")).toBe("Rent is due.");
});

it("describes where a citation is", () => {
  const place = (page_start: number | null, page_end: number | null, section: string | null) =>
    citationPlace(source, { page_start, page_end, section });
  expect(place(2, 2, "Lease > 4. Deposit")).toBe("Page 2, 4. Deposit");
  expect(place(2, 3, null)).toBe("Pages 2 to 3");
  expect(place(null, null, "Webhooks")).toBe("Webhooks");
  const of = (document_name: string, page_start: number | null, section: string | null) =>
    citationPlace(source, { page_start, page_end: page_start, section, document_name });
  expect(of("rents.xlsx", null, "Rent, May, rows 12-1020")).toBe("Rent, May, Rows 12 to 1020");
  expect(of("rents.CSV", null, "row 7")).toBe("Row 7");
  expect(of("notes.md", null, "Seats, rows 1-2")).toBe("Seats, rows 1-2");
  expect(of("roof.pptx", 3, "Costs")).toBe("Slide 3, Costs");
});

describe("markQuotes", () => {
  it("marks quotes and keeps all of the text", () => {
    const pieces = markQuotes("One. Two. Three.", ["Three.", "One."]);
    expect(pieces.filter((piece) => piece.marked).map((piece) => piece.text)).toEqual([
      "One.",
      "Three.",
    ]);
    expect(pieces.map((piece) => piece.text).join("")).toBe("One. Two. Three.");
  });
  it("ignores a quote that is not in the passage and joins overlaps", () => {
    expect(markQuotes("abcdef", ["zzz"])).toEqual([{ text: "abcdef", marked: false }]);
    const pieces = markQuotes("abcdef", ["abcd", "cdef"]);
    expect(pieces.map((piece) => piece.text).join("")).toBe("abcdef");
  });
});
