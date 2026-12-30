import { NAME } from "@/lib/content";

const PENS = ["yellow", "coral", "mint", "peach", "blue"];

/** The letters of the name, each with its own pen from design-tokens.css. */
export const LETTERS = [...NAME].map((letter, i) => ({
  letter,
  pen: `--pen-${PENS[i % PENS.length]}`,
}));
