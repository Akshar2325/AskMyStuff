"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { askAbout, FileActions } from "@/components/app/file-actions";
import { Page } from "@/components/app/shell";
import { StatusBadge } from "@/components/app/uploads";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { fileSize, originalFile } from "@/lib/files";
import { useFile } from "@/lib/queries";
import type { OutlineNode } from "@/lib/types";

export default function FilePage() {
  const { id } = useParams<{ id: string }>();
  const { data: file, error } = useFile(id);
  const router = useRouter();

  if (error) {
    return (
      <Page title="This file isn’t here" intro="It may have been deleted.">
        <Button asChild variant="secondary">
          <Link href="/app/files">See all files</Link>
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

  const original = originalFile(file);
  const facts = [
    ["Size", fileSize(file.size)],
    ["Pages", file.pages],
    ["Passages", file.passages || null],
    ["Added", new Date(file.created_at).toLocaleDateString(undefined, { dateStyle: "medium" })],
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
              <Link href={askAbout(file)}>Ask about this file</Link>
            </Button>
          )}
          <FileActions file={file} onDeleted={() => router.push("/app/files")} />
        </div>
      }
    >
      {file.error && (
        <p role="alert" className="mb-8 rounded-md bg-cream p-4 text-ink">
          {file.error}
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
          <h2 className="text-title-sm">Summary</h2>
          <p className="mt-3 leading-relaxed">{file.summary}</p>
        </section>
      )}
      {file.status === "ready" && (
        <section className="mt-10">
          <h2 className="text-title-sm">Outline</h2>
          {file.outline.length ? (
            <Outline nodes={file.outline} paged={file.pages !== null} />
          ) : (
            <p className="mt-3">This file has no headings, so there is no outline.</p>
          )}
        </section>
      )}
    </Page>
  );
}

function Outline({ nodes, paged }: { nodes: OutlineNode[]; paged: boolean }) {
  return (
    <ul className="mt-3 font-file text-lg text-ink [&_ul]:mt-0 [&_ul]:border-l [&_ul]:border-hairline [&_ul]:pl-5">
      {nodes.map((node, index) => (
        <li key={index}>
          <div className="flex items-baseline justify-between gap-6 py-1.5">
            <span>{node.title}</span>
            {paged && (
              <span className="shrink-0 font-sans text-sm text-quiet tabular-nums">
                Page {node.page_start}
              </span>
            )}
          </div>
          {node.children.length > 0 && <Outline nodes={node.children} paged={paged} />}
        </li>
      ))}
    </ul>
  );
}
