"use client";

import { Folder } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { savedText } from "@/lib/api-text";
import { fileSize, kindOf } from "@/lib/files";
import { useProjects } from "@/lib/queries";
import type { Project, StoredFile } from "@/lib/types";
import { FileActions } from "./file-actions";
import { FileIcon } from "./file-icon";
import { StatusBadge, StatusLine } from "./uploads";

export function FileList({
  files,
  uploading,
  showProject,
}: {
  files: StoredFile[];
  uploading: string[];
  showProject?: boolean;
}) {
  const { data: projects } = useProjects();
  if (!files.length && !uploading.length) return null;
  return (
    <ul className="stagger mt-8 divide-y divide-hairline border-y border-hairline">
      {uploading.map((name, index) => (
        <li key={`${name}-${index}`} className="relative flex min-h-16 items-center gap-4 py-3">
          <FileIcon name={name} />
          <span className="min-w-0 flex-1 truncate text-ink">{name}</span>
          <StatusBadge status="uploading" />
          <span className="size-9" />
          <StatusLine status="uploading" />
        </li>
      ))}
      {files.map((file) => (
        <FileRow
          key={file.id}
          file={file}
          project={
            showProject ? projects?.find((project) => project.id === file.project_id) : undefined
          }
        />
      ))}
    </ul>
  );
}

function FileRow({ file, project }: { file: StoredFile; project?: Project }) {
  const t = useTranslations("files");
  const words = useTranslations();
  const size = fileSize(t, file.size);
  return (
    <li className="relative flex min-h-16 items-center gap-4 py-3">
      <FileIcon name={file.name} />
      <div className="min-w-0 flex-1">
        <Link
          href={`/app/files/${file.id}`}
          className="block truncate font-medium text-ink underline-offset-4 hover:underline"
        >
          {file.name}
        </Link>
        <p className="mt-0.5 text-sm text-quiet">
          {file.error ? (
            <span className={file.status === "failed" ? "text-danger" : ""}>
              {savedText(words, file.error)}
            </span>
          ) : file.pages ? (
            t("details", {
              pages: t(kindOf(file.name) === "slides" ? "slideCount" : "pageCount", {
                count: file.pages,
              }),
              size,
            })
          ) : (
            size
          )}
        </p>
      </div>
      {project && (
        <Link
          href={`/app/projects/${project.id}`}
          className="hidden max-w-40 items-center gap-1.5 truncate text-sm text-quiet hover:text-ink sm:flex"
        >
          <Folder className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
          <span className="truncate">{project.name}</span>
        </Link>
      )}
      <StatusBadge status={file.status} />
      <FileActions file={file} />
      <StatusLine status={file.status} />
    </li>
  );
}
