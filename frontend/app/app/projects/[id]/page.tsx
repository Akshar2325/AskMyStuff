"use client";

import { FolderInput, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { FileList } from "@/components/app/file-list";
import { NameForm } from "@/components/app/project-dialogs";
import { Page } from "@/components/app/shell";
import { ThreadRow } from "@/components/app/sidebar";
import { StartChat } from "@/components/app/start-chat";
import { UploadZone } from "@/components/app/uploads";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { keys, useAction, useFiles, useProjects, useThreads, useUploading } from "@/lib/queries";
import type { Project, StoredFile } from "@/lib/types";

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const file = useSearchParams().get("file");
  const { data: projects, error } = useProjects();
  const { data: allFiles } = useFiles();
  const { data: allThreads } = useThreads();
  const uploading = useUploading(id);
  const project = projects?.find((item) => item.id === id);

  if (error || (projects && !project)) {
    return (
      <Page title="This project isn’t here" intro={error?.message ?? "It may have been deleted."}>
        <Button asChild>
          <Link href="/app">Start a new chat</Link>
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
  const threads = allThreads?.filter((thread) => thread.project_id === id) ?? [];
  const empty = files.length === 0 && uploading.length === 0;

  return (
    <Page
      title={project.name}
      intro={
        empty
          ? "Add files first. Chats in this project will answer from them and nothing else."
          : "Chats here answer only from the files of this project."
      }
      action={<ProjectMenu project={project} />}
    >
      {!empty && <StartChat key={`${id}-${file}`} files={files} file={file} projectId={id} />}
      {threads.length > 0 && (
        <section className="mt-12">
          <h2 className="text-title-sm">Chats</h2>
          <ul className="stagger mt-3 -ml-2.5 grid grid-cols-1 gap-0.5">
            {threads.map((thread) => (
              <ThreadRow key={thread.id} thread={thread} active={false} />
            ))}
          </ul>
        </section>
      )}
      <section className={empty ? "" : "mt-12"}>
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="text-title-sm">Files</h2>
          {others.length > 0 && <AddExisting projectId={id} files={others} />}
        </div>
        <UploadZone projectId={id} compact={!empty} />
        <FileList files={files} uploading={uploading} />
      </section>
    </Page>
  );
}

function AddExisting({ projectId, files }: { projectId: string; files: StoredFile[] }) {
  const { data: projects } = useProjects();
  const move = useAction(
    (id: string) => api(`/documents/${id}`, { method: "PATCH", body: { project_id: projectId } }),
    { refresh: [keys.files, keys.projects], done: "File moved here" },
  );
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary">
          <FolderInput strokeWidth={1.5} />
          Move a file here
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Move a file here"
        description="A file is in one project at a time, so it leaves the project it is in now."
      >
        <ul className="mt-4 divide-y divide-hairline border-y border-hairline">
          {files.map((file) => (
            <li key={file.id} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ink">{file.name}</span>
                <span className="block text-sm text-quiet">
                  {projects?.find((project) => project.id === file.project_id)?.name ??
                    "No project"}
                </span>
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={move.isPending}
                aria-label={`Move ${file.name}`}
                onClick={() => move.mutate(file.id)}
              >
                Move
              </Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

function ProjectMenu({ project }: { project: Project }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  const path = `/projects/${project.id}`;
  const rename = useAction((name: string) => api(path, { method: "PATCH", body: { name } }), {
    refresh: [keys.projects],
    done: "Project renamed",
  });
  const remove = useAction(
    async () => {
      await api(path, { method: "DELETE" });
      router.push("/app");
    },
    { refresh: [keys.projects, keys.files, keys.threads], done: "Project deleted" },
  );
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Project options">
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem onSelect={() => setDialog("rename")}>
            <Pencil strokeWidth={1.5} />
            Rename
          </MenuItem>
          <MenuItem danger onSelect={() => setDialog("delete")}>
            <Trash2 strokeWidth={1.5} />
            Delete
          </MenuItem>
        </MenuContent>
      </Menu>
      <Dialog open={dialog !== null} onOpenChange={() => setDialog(null)}>
        {dialog === "rename" ? (
          <DialogContent title="Rename project">
            <NameForm
              name={project.name}
              action="Rename"
              onSubmit={(name) => {
                setDialog(null);
                rename.mutate(name);
              }}
            />
          </DialogContent>
        ) : (
          <DialogContent
            title="Delete this project?"
            description="Its chats will be deleted. Its files stay in Files, without a project."
          >
            <div className="mt-6 flex justify-end gap-2">
              <DialogClose asChild>
                <Button variant="secondary">Cancel</Button>
              </DialogClose>
              <Button
                variant="danger"
                onClick={() => {
                  setDialog(null);
                  remove.mutate();
                }}
              >
                Delete project
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
