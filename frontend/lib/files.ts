import type { WordsOf } from "@/i18n/messages";
import { ApiError } from "./api";

export const MAX_MB = 10;
export const ACCEPT = {
  "application/pdf": [".pdf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "text/plain": [".txt"],
  "text/markdown": [".md"],
};
const EXTENSIONS = Object.values(ACCEPT).flat();

/** Why a file cannot be uploaded, or null when it can. The server checks again. */
export function rejection(file: { name: string; size: number }): ApiError | null {
  const name = file.name.toLowerCase();
  if (!EXTENSIONS.some((extension) => name.endsWith(extension))) {
    return new ApiError(0, "bad_type");
  }
  if (file.size > MAX_MB * 1024 * 1024)
    return new ApiError(0, "too_large", undefined, { limit: MAX_MB });
  if (file.size === 0) return new ApiError(0, "empty_file");
  return null;
}

/** The uploaded file itself, opened at a page if the browser can show it. */
export function originalFile(
  t: WordsOf<"files">,
  file: { id: string; name: string },
  page?: number | null,
) {
  const href = `/api/v1/documents/${file.id}/file${page ? `#page=${page}` : ""}`;
  if (file.name.toLowerCase().endsWith(".docx")) return { href, label: t("download") };
  return { href, label: page ? t("openAt", { page }) : t("open") };
}

export function fileSize(t: WordsOf<"files">, bytes: number): string {
  if (bytes < 1024) return t("bytes", { value: bytes });
  if (bytes < 1024 * 1024) return t("kilobytes", { value: Math.round(bytes / 1024) });
  return t("megabytes", { value: bytes / 1024 / 1024 });
}

/** `about` is a key of "files.samples" in messages/. */
export const SAMPLES = [
  { name: "rental-agreement.pdf", about: "lease" },
  { name: "biology-lecture-notes.docx", about: "notes" },
  { name: "fernhill-api-handbook.md", about: "handbook" },
] as const;

export async function fetchSample(name: string): Promise<File> {
  const response = await fetch(`/samples/${name}`);
  return new File([await response.blob()], name);
}

/** Questions that are known to have an answer in the sample files. */
const SAMPLE_QUESTIONS = {
  "rental-agreement.pdf": ["deposit", "dog"],
  "biology-lecture-notes.docx": ["glycolysis", "atp"],
  "fernhill-api-handbook.md": ["limit", "webhooks"],
} as const;

export function suggestions(t: WordsOf<"chat.suggest">, names: string[]): string[] {
  const known = names.flatMap((name) =>
    (SAMPLE_QUESTIONS[name as keyof typeof SAMPLE_QUESTIONS] ?? []).map((question) => t(question)),
  );
  const general = names.slice(0, 2).map((name) => t("summary", { name }));
  return [...known, ...general].slice(0, 4);
}
