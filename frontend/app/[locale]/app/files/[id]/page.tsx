"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useParams, useSearchParams } from "next/navigation";
import { askAbout, FileActions } from "@/components/app/file-actions";
import { FileFigures } from "@/components/app/figures";
import { Page } from "@/components/app/shell";
import { StatusBadge } from "@/components/app/uploads";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { Link, useRouter } from "@/i18n/navigation";
import { savedText } from "@/lib/api-text";
import { fileSize, kindOf, originalFile } from "@/lib/files";
import { useFile } from "@/lib/queries";
import type { OutlineNode } from "@/lib/types";

export default function FilePage() {
  const { id } = useParams<{ id: string }>();
  const { data: file, error } = useFile(id);
  const router = useRouter();
  const t = useTranslations("files");
  const words = useTranslations();
  const format = useFormatter();
  // Links from connected apps name the page that they mean.
  const page = Number(useSearchParams().get("page"));

  if (error) {
    return (
      <Page title={t("goneTitle")} intro={t("goneText")}>
        <Button asChild variant="secondary">
          <Link href="/app/files">{t("all")}</Link>
        </Button>
      </Page>
    );
  }
  if (!file) {
    return (
      <div className="mx-auto max-w-4xl px-8 py-12">
        <Skeleton className="h-9 w-80" />
        <Skeleton className="mt-8 h-48" />
      </div>
    );
  }

  const original = originalFile(t, file, page > 0 && page <= (file.pages ?? 0) ? page : null);
  const facts = [
    [t("size"), fileSize(t, file.size)],
    [
      t(kindOf(file.name) === "slides" ? "slides" : "pages"),
      file.pages && format.number(file.pages),
    ],
    [t("passages"), file.passages ? format.number(file.passages) : null],
    [t("added"), format.dateTime(new Date(file.created_at), { dateStyle: "medium" })],
  ].filter(([, value]) => value !== null);

  return (
    <Page
      title={file.name}
      intro={<StatusBadge status={file.status} />}
      action={
        <div className="flex flex-wrap justify-end gap-2">
          <Button asChild variant="secondary">
            <a href={original.href} target="_blank">
              {original.label}
            </a>
          </Button>
          {file.status === "ready" && (
            <Button asChild>
              <Link href={askAbout(file)}>{t("ask")}</Link>
            </Button>
          )}
          <FileActions file={file} onDeleted={() => router.push("/app/files")} />
        </div>
      }
    >
      {file.error && (
        <p role="alert" className="mb-8 rounded-md bg-cream p-4 text-ink">
          {savedText(words, file.error)}
        </p>
      )}
      <dl className="flex flex-wrap gap-x-12 gap-y-4 border-y border-hairline py-5">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-quiet">{label}</dt>
            <dd className="mt-0.5 font-medium text-ink tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {file.summary && (
        <section className="mt-10 max-w-2xl">
          <h2 className="text-title-sm">{t("summary")}</h2>
          <p className="mt-3 leading-relaxed">{file.summary}</p>
        </section>
      )}
      {file.status === "ready" && kindOf(file.name) === "table" && <Sheets sheets={file.outline} />}
      {file.status === "ready" && !["table", "photo"].includes(kindOf(file.name)) && (
        <section className="mt-10">
          <h2 className="text-title-sm">{t("outline")}</h2>
          {file.outline.length ? (
            <Outline
              nodes={file.outline}
              page={file.pages === null ? null : kindOf(file.name) === "slides" ? "slide" : "page"}
            />
          ) : (
            <p className="mt-3">{t("noOutline")}</p>
          )}
        </section>
      )}
      <FileFigures file={file} />
    </Page>
  );
}

/** The sheets of a table with their columns, which are the words to ask with. */
function Sheets({ sheets }: { sheets: OutlineNode[] }) {
  const t = useTranslations("inside");
  return (
    <section className="mt-10">
      <h2 className="text-title-sm">{t(sheets[0]?.title ? "sheets" : "columns")}</h2>
      <ul className="mt-3 divide-y divide-hairline border-y border-hairline">
        {sheets.map((sheet, index) => (
          <li key={index} className="py-4">
            <p className="flex items-baseline justify-between gap-6">
              <span className="min-w-0 font-file text-lg break-words text-ink">{sheet.title}</span>
              <span className="shrink-0 text-sm text-quiet tabular-nums">
                {t("rowCount", { count: sheet.rows ?? 0 })}
              </span>
            </p>
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={t("columns")}>
              {sheet.columns?.map((name) => (
                <li
                  key={name}
                  className="max-w-full rounded-sm bg-ink/5 px-2 py-1 font-file text-base break-words text-ink"
                >
                  {name}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Outline({ nodes, page }: { nodes: OutlineNode[]; page: "page" | "slide" | null }) {
  const t = useTranslations("files");
  return (
    <ul className="mt-3 font-file text-lg text-ink [&_ul]:mt-0 [&_ul]:border-l [&_ul]:border-hairline [&_ul]:pl-5">
      {nodes.map((node, index) => (
        <li key={index}>
          <div className="flex items-baseline justify-between gap-6 py-1.5">
            <span>{node.title}</span>
            {page && (
              <span className="shrink-0 font-sans text-sm text-quiet tabular-nums">
                {t(page, { page: node.page_start })}
              </span>
            )}
          </div>
          {node.children.length > 0 && <Outline nodes={node.children} page={page} />}
        </li>
      ))}
    </ul>
  );
}
