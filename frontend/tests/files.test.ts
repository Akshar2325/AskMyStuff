import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { pictureWords } from "@/components/app/figures";
import { ACCEPT, kindOf, originalFile, rejection } from "@/lib/files";
import { words } from "./words";

it("takes the same kinds of files as the API", () => {
  const api = readFileSync("../backend/app/ingestion/parse.py", "utf8");
  const theirs = api.slice(api.indexOf("EXTENSIONS = {"), api.indexOf("TABLES = "));
  expect([...theirs.matchAll(/"(\.\w+)"/g)].map((match) => match[1]).sort()).toEqual(
    Object.values(ACCEPT).flat().sort(),
  );
  expect(rejection({ name: "Rents.XLSX", size: 5 })).toBeNull();
  expect(rejection({ name: "drawing.svg", size: 5 })?.code).toBe("bad_type");
});

it("opens in the browser what a browser can show, and downloads the rest", () => {
  const t = ((key: string) => key) as unknown as Parameters<typeof originalFile>[0];
  const label = (name: string) => originalFile(t, { id: "1", name }, 2).label;
  expect(["a.pdf", "a.md", "a.JPG"].map(label)).toEqual(["openAt", "open", "open"]);
  expect(["a.docx", "a.xlsx", "a.pptx", "a.html", "a.csv"].map(label)).toEqual(
    Array(5).fill("download"),
  );
  expect(originalFile(t, { id: "1", name: "roof.pptx" }, 2).href).not.toContain("#");
  expect([kindOf("Roof.PPTX"), kindOf("a.tsv"), kindOf("README")]).toEqual([
    "slides",
    "table",
    "text",
  ]);
});

it("keeps the words of a file apart from what an AI sees in its picture", () => {
  const api = readFileSync("../backend/app/rag/search.py", "utf8");
  const shows = /SHOWS = "(.+)"/.exec(api)![1];
  expect(pictureWords(`Figure 1: The valve\n\n${shows}A red valve.`)).toEqual({
    said: "Figure 1: The valve",
    seen: "A red valve.",
  });
  expect(pictureWords("Only words")).toEqual({ said: "Only words", seen: "" });
  expect(words("inside.pictures")).toBe("Pictures and diagrams");
});
