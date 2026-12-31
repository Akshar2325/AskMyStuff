import { expect, it } from "vitest";
import {
  amountText,
  calculations,
  plainFunction,
  writtenOut,
  type Calculation,
} from "@/lib/calculation";
import type { ToolStep } from "@/lib/chat";

const values = [
  { name: "rent", label: "Rent", amount: "1450.00", source: "S1" },
  { name: "deposit", label: "Deposit", amount: "2175", source: "S2" },
];
const sum = (formula: string): Calculation => ({ id: "1", formula, values, result: "3625.00" });
const step = (status: string): ToolStep =>
  ({
    id: "1",
    name: "calculate",
    input: { formula: "sum()", values },
    status,
    preview: "3625.00",
    durationMs: 1,
  }) as ToolStep;

it("shows only sums that worked", () => {
  expect(calculations([step("done"), step("failed"), step("running")])).toEqual([sum("sum()")]);
});

it("names a sum over everything and writes any other formula out", () => {
  expect(plainFunction(sum("sum()"))).toBe("sum");
  expect(plainFunction(sum("average(rent, deposit)"))).toBe("average");
  expect(plainFunction(sum("max(rent)"))).toBeNull();
  expect(plainFunction(sum("rent + deposit"))).toBeNull();
  const text = (formula: string) =>
    writtenOut(sum(formula), (amount) => amountText("en", amount), String);
  expect(text("rent*12 + deposit / 2")).toBe("1,450.00 × 12 + 2,175 ÷ 2");
  expect(text("(deposit - rent) * 1000")).toBe("(2,175 − 1,450.00) × 1,000");
  expect(text("max(rent, deposit)")).toBe("max(1,450.00, 2,175)");
});

it("keeps every digit and groups like the language does", () => {
  expect(amountText("en", "12345678901234567.89")).toBe("12,345,678,901,234,567.89");
  expect(amountText("de", "1450.50")).toBe("1.450,50");
  expect(amountText("hi", "1500000")).toBe("15,00,000");
  expect(amountText("en", "-3")).toBe("-3");
});
