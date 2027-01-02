import type { WordsOf } from "@/i18n/messages";
import { ApiError } from "./api";

export const MAX_MB = 10;
/** Only for the texts. The API checks it, with its own setting MAX_PAGES. */
export const MAX_PAGES = Number(process.env.NEXT_PUBLIC_MAX_PAGES || "700");
export const ACCEPT = {
  "application/pdf": [".pdf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": [".pptx"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
  "application/vnd.ms-excel": [".xls"],
  "text/csv": [".csv"],
  "text/tab-separated-values": [".tsv"],
  "text/plain": [".txt"],
  "text/markdown": [".md"],
  "text/html": [".html", ".htm"],
  "image/png": [".png"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/webp": [".webp"],
};
const EXTENSIONS = Object.values(ACCEPT).flat();
/** For the file window of the browser. */
export const PICKER = EXTENSIONS.join(",");

/** What a file is, by the ending of its name, which it keeps when someone renames it. */
export function kindOf(name: string): "pdf" | "slides" | "table" | "photo" | "page" | "text" {
  const ending = name.toLowerCase().split(".").at(-1) ?? "";
  if (ending === "pdf") return "pdf";
  if (ending === "pptx") return "slides";
  if (["xlsx", "xls", "csv", "tsv"].includes(ending)) return "table";
  if (["png", "jpg", "jpeg", "webp"].includes(ending)) return "photo";
  if (["html", "htm"].includes(ending)) return "page";
  return "text";
}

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
  const href = `/api/v1/documents/${file.id}/file`;
  const kind = kindOf(file.name);
  if (kind === "pdf" && page) return { href: `${href}#page=${page}`, label: t("openAt", { page }) };
  // The others open in the program that is made for them.
  const opens = kind === "pdf" || kind === "photo" || /\.(txt|md)$/i.test(file.name);
  return { href, label: t(opens ? "open" : "download") };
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
