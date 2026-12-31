import type { ToolStep } from "./chat";

export type CalculationValue = { name: string; label: string; amount: string; source: string };
export type Calculation = {
  id: string;
  formula: string;
  values: CalculationValue[];
  result: string;
};

const FUNCTIONS = ["sum", "average", "min", "max", "count"] as const;
export type CalculationName = (typeof FUNCTIONS)[number];

/** The sums behind an answer. One that failed is only in the list of steps. */
export function calculations(steps: ToolStep[]): Calculation[] {
  return steps
    .filter(({ name, status, preview }) => name === "calculate" && status === "done" && preview)
    .map(({ id, input, preview }) => ({
      id,
      formula: String(input.formula).trim(),
      values: input.values as CalculationValue[],
      result: preview!,
    }));
}

/** "sum()" or "average(a, b)" over all numbers needs no formula, only the word for it. */
export function plainFunction({ formula, values }: Calculation): CalculationName | null {
  const match = /^(\w+)\(([\w\s,]*)\)$/.exec(formula);
  const name = FUNCTIONS.find((each) => each === match?.[1]);
  const names = match?.[2].split(",").filter((part) => part.trim()) ?? [];
  return name && (!names.length || names.length === values.length) ? name : null;
}

/** The formula with the numbers in it: "rent * 12 + deposit" is "1,450 × 12 + 2,175". */
export function writtenOut(
  { formula, values }: Calculation,
  number: (amount: string) => string,
  word: (name: CalculationName) => string,
): string {
  const amounts = new Map(values.map(({ name, amount }) => [name, amount]));
  return formula.replace(/[\p{L}_][\p{L}\p{N}_]*|\s*([-+*/])\s*|\d+(?:\.\d+)?/gu, (part, sign) => {
    if (sign) return { "+": " + ", "-": " − ", "*": " × ", "/": " ÷ " }[sign as string]!;
    if (/^\d/.test(part)) return number(part);
    const name = FUNCTIONS.find((each) => each === part);
    return name ? word(name).toLowerCase() : number(amounts.get(part) ?? part);
  });
}

/** Grouped like the reader's language does it, with exactly the decimals that are there. */
export function amountText(locale: string, amount: string): string {
  const decimals = amount.split(".")[1]?.length ?? 0;
  const format = new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  // As text, because a JavaScript number cannot hold every digit of a long one.
  return format.format(amount as `${number}`);
}
