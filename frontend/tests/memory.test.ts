import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { MEMORY_LIMITS } from "@/lib/memory";

it("shows the limits that the API really has", () => {
  const api = readFileSync("../backend/app/memory/service.py", "utf8");
  const { about, work } = MEMORY_LIMITS;
  expect(api).toContain(`= {"about": ${about.lines}, "work": ${work.lines}}`);
  expect(api).toContain(`= {"about": ${about.length}, "work": ${work.length}}`);
});
