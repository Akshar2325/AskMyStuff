"use client";

import { FileList } from "@/components/app/file-list";
import { Page } from "@/components/app/shell";
import { SampleFiles, UploadZone } from "@/components/app/uploads";
import { Skeleton } from "@/components/ui/misc";
import { useFiles, useUploading, useUsage } from "@/lib/queries";

export default function FilesPage() {
  const { data: files, error } = useFiles();
  const uploading = useUploading();
  const { data: usage } = useUsage();
  const empty = files?.length === 0 && uploading.length === 0;

  return (
    <Page
      title="Files"
      intro={
        files?.length
          ? `${files.length} of ${usage?.files.limit ?? "…"} files. Answers come from these and nothing else.`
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
      <FileList files={files ?? []} uploading={uploading} showProject />
      <div className="mt-8">
        <SampleFiles />
      </div>
    </Page>
  );
}
