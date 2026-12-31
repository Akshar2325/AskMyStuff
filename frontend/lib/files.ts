import type { FileStatus } from "./types";

export const MAX_MB = 10;
export const ACCEPT = {
  "application/pdf": [".pdf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "text/plain": [".txt"],
  "text/markdown": [".md"],
};
const EXTENSIONS = Object.values(ACCEPT).flat();

/** Why a file cannot be uploaded, or null when it can. The server checks again. */
export function rejectReason(file: { name: string; size: number }): string | null {
  const name = file.name.toLowerCase();
  if (!EXTENSIONS.some((extension) => name.endsWith(extension))) {
    return "Only PDF, DOCX, TXT and MD files work.";
  }
  if (file.size > MAX_MB * 1024 * 1024) return `This file is over the ${MAX_MB} MB limit.`;
  if (file.size === 0) return "This file is empty.";
  return null;
}

/** The uploaded file itself, opened at a page if the browser can show it. */
export function originalFile(file: { id: string; name: string }, page?: number | null) {
  return {
    href: `/api/v1/documents/${file.id}/file${page ? `#page=${page}` : ""}`,
    label: file.name.toLowerCase().endsWith(".docx")
      ? "Download the original"
      : "Open the original",
  };
}

export const STATUS_LABEL: Record<FileStatus, string> = {
  uploaded: "Waiting",
  parsing: "Reading",
  indexing: "Indexing",
  ready: "Ready",
  failed: "Failed",
};

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const SAMPLES = [
  { name: "rental-agreement.pdf", about: "A two-page flat lease" },
  { name: "biology-lecture-notes.docx", about: "Notes on cell respiration" },
  { name: "fernhill-api-handbook.md", about: "Developer docs for an API" },
];

export async function fetchSample(name: string): Promise<File> {
  const response = await fetch(`/samples/${name}`);
  return new File([await response.blob()], name);
}

/** Questions that are known to have an answer in the sample files. */
const SAMPLE_QUESTIONS: Record<string, string[]> = {
  "rental-agreement.pdf": [
    "How many days does the landlord have to return the deposit?",
    "Can I keep a dog in the flat?",
  ],
  "biology-lecture-notes.docx": [
    "Where does glycolysis take place?",
    "What is the net ATP gain from glycolysis?",
  ],
  "fernhill-api-handbook.md": [
    "How many requests per minute does the API allow?",
    "How are webhooks signed?",
  ],
};

export function suggestions(names: string[]): string[] {
  const known = names.flatMap((name) => SAMPLE_QUESTIONS[name]?.slice(0, 2) ?? []);
  const general = names.slice(0, 2).map((name) => `Summarize ${name}`);
  return [...known, ...general].slice(0, 4);
}
