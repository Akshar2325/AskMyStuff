"use client";

import Link from "next/link";
import { FileActions } from "@/components/app/file-actions";
import { Page } from "@/components/app/shell";
import { SampleFiles, StatusBadge, UploadZone } from "@/components/app/uploads";
import { Skeleton } from "@/components/ui/misc";
import { fileSize } from "@/lib/files";
import { useFiles, useUploading } from "@/lib/queries";
import type { StoredFile } from "@/lib/types";

export default function FilesPage() {
  const { data: files, error } = useFiles();
  const uploading = useUploading();
  const empty = files?.length === 0 && uploading.length === 0;

  return (
    <Page
      title="Files"
      intro={
        files?.length
          ? `${files.length} of 20 files. Answers come from these and nothing else.`
          : "Answers come from the files you add here and nothing else."
      }
    >
      <UploadZone compact={!empty} />
      {error && (
        <p role="alert" className="mt-8 text-danger">
          {error.message}
        </p>
      )}
      {!files && !error && (
        <div className="mt-8 grid gap-4">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      )}
      {!empty && (
        <ul className="mt-8 divide-y divide-hairline border-y border-hairline empty:hidden">
          {uploading.map((name, index) => (
            <li key={`${name}-${index}`} className="flex min-h-16 items-center gap-4 py-3">
              <span className="min-w-0 flex-1 truncate text-ink">{name}</span>
              <StatusBadge status="uploading" />
              <span className="size-9" />
            </li>
          ))}
          {files?.map((file) => (
            <FileRow key={file.id} file={file} />
          ))}
        </ul>
      )}
      <div className="mt-8">
        <SampleFiles />
      </div>
    </Page>
  );
}

function FileRow({ file }: { file: StoredFile }) {
  const details = [
    file.pages && `${file.pages} ${file.pages === 1 ? "page" : "pages"}`,
    fileSize(file.size),
  ].filter(Boolean);
  return (
    <li className="flex min-h-16 items-center gap-4 py-3">
      <div className="min-w-0 flex-1">
        <Link
          href={`/app/files/${file.id}`}
          className="block truncate font-medium text-ink underline-offset-4 hover:underline"
        >
          {file.name}
        </Link>
        <p className="mt-0.5 text-sm text-quiet">
          {file.error ? (
            <span className={file.status === "failed" ? "text-danger" : ""}>{file.error}</span>
          ) : (
            details.join(", ")
          )}
        </p>
      </div>
      <StatusBadge status={file.status} />
      <FileActions file={file} />
    </li>
  );
}
