"use client";

import { Check, CircleAlert, Globe, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useDropzone } from "react-dropzone";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Spinner } from "@/components/ui/misc";
import { fetchSample, MAX_PAGES, PICKER, SAMPLES } from "@/lib/files";
import { useAction, useFiles, useUpload, useWebPage } from "@/lib/queries";
import type { FileStatus, StoredFile } from "@/lib/types";
import { cn } from "@/lib/utils";

export function UploadZone({
  onUploaded,
  compact,
  projectId,
}: {
  onUploaded?: (files: StoredFile[]) => void;
  compact?: boolean;
  projectId?: string;
}) {
  const t = useTranslations("files");
  const upload = useUpload(projectId);
  // Types are checked by useUpload, which explains the problem. The dropzone would only refuse.
  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    noClick: true,
    noKeyboard: true,
    onDrop: async (files) => {
      const done = await upload(files);
      if (done.length) onUploaded?.(done);
    },
  });
  return (
    <div
      {...getRootProps()}
      className={cn(
        "flex flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-border-strong text-center transition-[background-color,border-color,scale] duration-200",
        compact ? "px-6 py-8" : "px-6 py-14",
        isDragActive && "scale-[1.01] border-solid border-ink bg-yellow/25",
      )}
    >
      <input {...getInputProps({ accept: PICKER, "aria-label": t("choose") })} />
      <p className="text-title-sm text-ink">{t(isDragActive ? "dropNow" : "drop")}</p>
      <Button onClick={open}>
        <Upload strokeWidth={1.5} />
        {t("choose")}
      </Button>
      <p className="text-sm text-quiet">{t("limits", { pages: MAX_PAGES })}</p>
      <WebPage projectId={projectId} onAdded={(file) => onUploaded?.([file])} />
    </div>
  );
}

function WebPage({
  projectId,
  onAdded,
}: {
  projectId?: string;
  onAdded: (file: StoredFile) => void;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const add = useWebPage(projectId, (file) => {
    setOpen(false);
    onAdded(file);
  });
  if (!open) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Globe strokeWidth={1.5} />
        {t("files.webPage")}
      </Button>
    );
  }
  return (
    <form
      className="enter flex w-full max-w-lg gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        add.mutate(String(new FormData(event.currentTarget).get("url")));
      }}
    >
      <Input
        type="url"
        name="url"
        aria-label={t("files.webAddress")}
        placeholder="https://"
        maxLength={2000}
        required
        autoFocus
      />
      <Button type="submit" className="h-11" disabled={add.isPending}>
        {add.isPending && <Spinner />}
        {t("common.add")}
      </Button>
    </form>
  );
}

export function SampleFiles({ projectId }: { projectId?: string }) {
  const t = useTranslations("files.samples");
  const upload = useUpload(projectId);
  const { data: files } = useFiles();
  const add = useAction(async (name: string) => {
    await upload([await fetchSample(name)]);
  });
  const left = SAMPLES.filter((sample) => !files?.some((file) => file.name === sample.name));
  if (!left.length) return null;
  return (
    <div>
      <p className="text-sm text-quiet">{t("title")}</p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-3">
        {left.map((sample) => (
          <li key={sample.name}>
            <button
              type="button"
              disabled={add.isPending}
              onClick={() => add.mutate(sample.name)}
              className="h-full w-full rounded-md border border-hairline p-4 text-left transition-colors duration-150 hover:border-border-strong hover:bg-surface-soft disabled:opacity-50"
            >
              <span className="block text-sm font-medium break-words text-ink">{sample.name}</span>
              <span className="mt-1 block text-sm text-quiet">{t(sample.about)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StatusBadge({ status }: { status: FileStatus | "uploading" }) {
  const t = useTranslations("files.status");
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-sm whitespace-nowrap text-quiet",
        status === "ready" && "text-success",
        status === "failed" && "font-medium text-danger",
      )}
    >
      {status === "ready" ? (
        <Check key="ready" className="pop size-4" strokeWidth={1.5} aria-hidden />
      ) : status === "failed" ? (
        <CircleAlert className="size-4" strokeWidth={1.5} aria-hidden />
      ) : (
        <Spinner />
      )}
      {t(status)}
    </span>
  );
}

const PROGRESS: Record<FileStatus | "uploading", number> = {
  uploading: 0.12,
  uploaded: 0.3,
  parsing: 0.55,
  indexing: 0.85,
  ready: 1,
  failed: 1,
};

/** A highlighter stroke along the bottom of a file's row, as long as the work that is done. */
export function StatusLine({ status }: { status: FileStatus | "uploading" }) {
  const settled = status === "ready" || status === "failed";
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-x-0 -bottom-px h-0.5 origin-left bg-yellow transition-[transform,opacity] duration-700 ease-out",
        settled && "opacity-0 delay-300",
      )}
      style={{ transform: `scaleX(${PROGRESS[status]})` }}
    />
  );
}
