import type { WordsOf } from "@/i18n/messages";

/**
 * The pages that can be read on the landing page, in book order. Their text is "paper" in messages/.
 * In English it is the same as in the sample files people can try.
 */
export type PilePage = {
  question: string;
  answer: string;
  file: string;
  /** Where the answer is in the file: "page 1, Deposit". */
  place: string;
  title: string;
  before: string[];
  heading: string;
  /** The paragraph that holds the answer, split around the highlighted line. */
  lead: string;
  line: string;
  rest: string;
  after: string[];
};

const PAGES = [
  { page: "deposit", file: "rental-agreement.pdf" },
  { page: "glycolysis", file: "biology-lecture-notes.docx" },
  { page: "webhooks", file: "fernhill-api-handbook.md" },
  { page: "pets", file: "rental-agreement.pdf" },
  { page: "rubisco", file: "biology-lecture-notes.docx" },
] as const;

export const PAGE_COUNT = PAGES.length;

export const pilePages = (t: WordsOf<"paper">): PilePage[] =>
  PAGES.map(({ page, file }) => ({
    file,
    question: t(`${page}.question`),
    answer: t(`${page}.answer`),
    place: t(`${page}.place`),
    title: t(`${page}.title`),
    before: [t(`${page}.before1`), t(`${page}.before2`)],
    heading: t(`${page}.heading`),
    // On the other pages the paragraph starts with the answer.
    lead: page === "deposit" || page === "webhooks" ? t(`${page}.lead`) : "",
    line: t(`${page}.line`),
    rest: t(`${page}.rest`),
    after: [t(`${page}.after1`), t(`${page}.after2`)],
  }));
