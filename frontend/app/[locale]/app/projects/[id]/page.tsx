"use client";

import { FolderInput, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useParams, useSearchParams } from "next/navigation";
import { useState } from "react";
import { FileList } from "@/components/app/file-list";
import { NameForm } from "@/components/app/project-dialogs";
import { Page } from "@/components/app/shell";
import { StartChat } from "@/components/app/start-chat";
import { UploadZone } from "@/components/app/uploads";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Skeleton } from "@/components/ui/misc";
import { Link, useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { useErrorText } from "@/lib/api-text";
import { keys, useAction, useFiles, useProjects, useUploading } from "@/lib/queries";
import type { Project, StoredFile } from "@/lib/types";

export default function ProjectPage() {
  const t = useTranslations("projects");
  const chat = useTranslations("chat");
  const errorText = useErrorText();
  const { id } = useParams<{ id: string }>();
  const file = useSearchParams().get("file");
  const { data: projects, error } = useProjects();
  const { data: allFiles } = useFiles();
  const uploading = useUploading(id);
  const project = projects?.find((item) => item.id === id);

  if (error || (projects && !project)) {
    return (
      <Page title={t("goneTitle")} intro={error ? errorText(error) : t("goneText")}>
        <Button asChild>
          <Link href="/app">{chat("startNew")}</Link>
        </Button>
      </Page>
    );
  }
  if (!project || !allFiles) {
    return (
      <div className="mx-auto max-w-4xl px-8 py-12">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="mt-8 h-40" />
      </div>
    );
  }

  const files = allFiles.filter((item) => item.project_id === id);
  const others = allFiles.filter((item) => item.project_id !== id);
  const empty = files.length === 0 && uploading.length === 0;

  return (
    <Page
      title={project.name}
      intro={t(empty ? "introEmpty" : "intro")}
      action={<ProjectMenu project={project} />}
    >
      {!empty && <StartChat key={`${id}-${file}`} files={files} file={file} projectId={id} />}
      <section className={empty ? "" : "mt-12"}>
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="text-title-sm">{t("files")}</h2>
          {others.length > 0 && <AddExisting projectId={id} files={others} />}
        </div>
        <UploadZone projectId={id} compact={!empty} />
        <FileList files={files} uploading={uploading} />
      </section>
    </Page>
  );
}

function AddExisting({ projectId, files }: { projectId: string; files: StoredFile[] }) {
  const t = useTranslations("projects");
  const { data: projects } = useProjects();
  const move = useAction(
    (id: string) => api(`/documents/${id}`, { method: "PATCH", body: { project_id: projectId } }),
    { refresh: [keys.files, keys.projects], done: t("movedHere") },
  );
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary">
          <FolderInput strokeWidth={1.5} />
          {t("moveHere")}
        </Button>
      </DialogTrigger>
      <DialogContent title={t("moveHere")} description={t("moveHereText")}>
        <ul className="mt-4 divide-y divide-hairline border-y border-hairline">
          {files.map((file) => (
            <li key={file.id} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ink">{file.name}</span>
                <span className="block text-sm text-quiet">
                  {projects?.find((project) => project.id === file.project_id)?.name ??
                    t("noProject")}
                </span>
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={move.isPending}
                aria-label={t("moveFile", { name: file.name })}
                onClick={() => move.mutate(file.id)}
              >
                {t("move")}
              </Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

function ProjectMenu({ project }: { project: Project }) {
  const t = useTranslations("projects");
  const common = useTranslations("common");
  const router = useRouter();
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  const path = `/projects/${project.id}`;
  const rename = useAction((name: string) => api(path, { method: "PATCH", body: { name } }), {
    refresh: [keys.projects],
    done: t("renamed"),
  });
  const remove = useAction(
    async () => {
      await api(path, { method: "DELETE" });
      router.push("/app");
    },
    { refresh: [keys.projects, keys.files, keys.threads], done: t("deleted") },
  );
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t("options")}>
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem onSelect={() => setDialog("rename")}>
            <Pencil strokeWidth={1.5} />
            {common("rename")}
          </MenuItem>
          <MenuItem danger onSelect={() => setDialog("delete")}>
            <Trash2 strokeWidth={1.5} />
            {common("delete")}
          </MenuItem>
        </MenuContent>
      </Menu>
      <Dialog open={dialog !== null} onOpenChange={() => setDialog(null)}>
        {dialog === "rename" ? (
          <DialogContent title={t("renameTitle")}>
            <NameForm
              name={project.name}
              action={common("rename")}
              onSubmit={(name) => {
                setDialog(null);
                rename.mutate(name);
              }}
            />
          </DialogContent>
        ) : (
          <DialogContent title={t("deleteTitle")} description={t("deleteText")}>
            <div className="mt-6 flex justify-end gap-2">
              <DialogClose asChild>
                <Button variant="secondary">{common("cancel")}</Button>
              </DialogClose>
              <Button
                variant="danger"
                onClick={() => {
                  setDialog(null);
                  remove.mutate();
                }}
              >
                {t("deleteAction")}
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
