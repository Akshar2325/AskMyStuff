"use client";

import { useTranslations } from "next-intl";
import { FileList } from "@/components/app/file-list";
import { Page } from "@/components/app/shell";
import { SampleFiles, UploadZone } from "@/components/app/uploads";
import { Skeleton } from "@/components/ui/misc";
import { useErrorText } from "@/lib/api-text";
import { useFiles, useUploading, useUsage } from "@/lib/queries";

export default function FilesPage() {
  const t = useTranslations("files");
  const errorText = useErrorText();
  const { data: files, error } = useFiles();
  const uploading = useUploading();
  const { data: usage } = useUsage();
  const empty = files?.length === 0 && uploading.length === 0;

  return (
    <Page
      title={t("title")}
      intro={
        !files?.length
          ? t("introEmpty")
          : usage
            ? t("intro", { count: files.length, limit: usage.files.limit })
            : t("introUnknown")
      }
    >
      <UploadZone compact={!empty} />
      {error && (
        <p role="alert" className="mt-8 text-danger">
          {errorText(error)}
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
