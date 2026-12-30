"use client";

import { Check, CircleAlert, Upload } from "lucide-react";
import { useDropzone } from "react-dropzone";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { fetchSample, SAMPLES, STATUS_LABEL } from "@/lib/files";
import { useAction, useFiles, useUpload } from "@/lib/queries";
import type { FileStatus, StoredFile } from "@/lib/types";
import { cn } from "@/lib/utils";

const PICKER = ".pdf,.docx,.txt,.md";

export function UploadZone({
  onUploaded,
  compact,
}: {
  onUploaded?: (files: StoredFile[]) => void;
  compact?: boolean;
}) {
  const upload = useUpload();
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
        "flex flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-border-strong text-center transition-colors duration-150",
        compact ? "px-6 py-8" : "px-6 py-14",
        isDragActive && "border-solid border-ink bg-yellow/25",
      )}
    >
      <input {...getInputProps({ accept: PICKER, "aria-label": "Choose files" })} />
      <p className="text-title-sm text-ink">
        {isDragActive ? "Drop to upload" : "Drop files here, or choose them"}
      </p>
      <Button onClick={open}>
        <Upload strokeWidth={1.5} />
        Choose files
      </Button>
      <p className="text-sm text-quiet">PDF, DOCX, TXT or MD, up to 10 MB and 200 pages each</p>
    </div>
  );
}

export function SampleFiles({ onUploaded }: { onUploaded?: (files: StoredFile[]) => void }) {
  const upload = useUpload();
  const { data: files } = useFiles();
  const add = useAction(async (name: string) => {
    const done = await upload([await fetchSample(name)]);
    if (done.length) onUploaded?.(done);
  });
  const left = SAMPLES.filter((sample) => !files?.some((file) => file.name === sample.name));
  if (!left.length) return null;
  return (
    <div>
      <p className="text-sm text-quiet">No file at hand? Add a sample.</p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-3">
        {left.map((sample) => (
          <li key={sample.name}>
            <button
              type="button"
              disabled={add.isPending}
              onClick={() => add.mutate(sample.name)}
              className="h-full w-full rounded-md border border-hairline p-4 text-left transition-colors duration-150 hover:border-border-strong disabled:opacity-50"
            >
              <span className="block text-sm font-medium break-words text-ink">{sample.name}</span>
              <span className="mt-1 block text-sm text-quiet">{sample.about}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StatusBadge({ status }: { status: FileStatus | "uploading" }) {
  const label = status === "uploading" ? "Uploading" : STATUS_LABEL[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-sm whitespace-nowrap text-quiet",
        status === "ready" && "text-success",
        status === "failed" && "font-medium text-danger",
      )}
    >
      {status === "ready" ? (
        <Check className="size-4" strokeWidth={1.5} aria-hidden />
      ) : status === "failed" ? (
        <CircleAlert className="size-4" strokeWidth={1.5} aria-hidden />
      ) : (
        <Spinner />
      )}
      {label}
    </span>
  );
}
