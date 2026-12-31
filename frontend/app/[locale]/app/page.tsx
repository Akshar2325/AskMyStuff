"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { StartChat } from "@/components/app/start-chat";
import { SampleFiles, UploadZone } from "@/components/app/uploads";
import { Skeleton } from "@/components/ui/misc";
import { useErrorText } from "@/lib/api-text";
import { useFiles } from "@/lib/queries";

export default function NewChatPage() {
  const t = useTranslations("chat");
  const errorText = useErrorText();
  const file = useSearchParams().get("file");
  const { data: files, error } = useFiles();

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-5 py-10 sm:px-8">
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
        {!files && !error && <Skeleton className="h-40" />}
        {files?.length === 0 && (
          <>
            <h1 className="text-display-md">{t("emptyTitle")}</h1>
            <p className="mt-2 mb-8 leading-relaxed">{t("emptyText")}</p>
            <UploadZone />
            <div className="mt-8">
              <SampleFiles />
            </div>
          </>
        )}
        {files && files.length > 0 && (
          <>
            <h1 className="mb-6 text-display-md">{t("newTitle")}</h1>
            <StartChat key={file} files={files} file={file} />
          </>
        )}
      </div>
    </div>
  );
}
