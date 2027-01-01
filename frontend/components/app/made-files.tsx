"use client";

import { Download, FileArchive, FileSpreadsheet, FileText } from "lucide-react";
import { useTranslations } from "next-intl";
import { fileSize } from "@/lib/files";
import type { MadeFile } from "@/lib/types";

/** What the AI made for this answer. Each file is put together again when it is downloaded. */
export function MadeFiles({ files }: { files: MadeFile[] }) {
  const t = useTranslations("chat.made");
  const words = useTranslations("files");
  if (!files.length) return null;
  return (
    <ul aria-label={t("list")} className="stagger mt-4 grid gap-2 print:hidden">
      {files.map(({ id, name, size, contains, gone }) => {
        const ending = name.split(".").at(-1)!;
        const Icon =
          ending === "zip"
            ? FileArchive
            : ending === "csv" || ending === "xlsx"
              ? FileSpreadsheet
              : FileText;
        const address = `/api/v1/made-files/${id}`;
        return (
          <li
            key={id}
            className="flex max-w-lg items-center gap-3 rounded-md border border-hairline p-3 text-sm"
          >
            <Icon className="size-5 shrink-0 text-quiet" strokeWidth={1.5} aria-hidden />
            <span className="min-w-0 flex-1">
              {ending === "pdf" && !gone ? (
                <a
                  href={`${address}?view=true`}
                  target="_blank"
                  className="block font-medium break-words text-ink underline-offset-4 hover:underline"
                >
                  {name}
                </a>
              ) : (
                <span className="block font-medium break-words text-ink">{name}</span>
              )}
              <span className="block break-words text-quiet">
                {gone
                  ? t("gone")
                  : [ending.toUpperCase(), fileSize(words, size), ...contains].join(" · ")}
              </span>
            </span>
            {!gone && (
              <a
                href={address}
                download
                aria-label={t("download", { name })}
                title={t("download", { name })}
                className="grid size-10 shrink-0 place-items-center rounded-md text-ink transition-colors duration-150 hover:bg-ink/5"
              >
                <Download className="size-5" strokeWidth={1.5} aria-hidden />
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
