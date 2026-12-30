"use client";

import {
  FolderInput,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { api } from "@/lib/api";
import { keys, useAction, useProjects } from "@/lib/queries";
import type { StoredFile } from "@/lib/types";

/** A file in a project is asked about inside that project. */
export const askAbout = (file: StoredFile) =>
  `${file.project_id ? `/app/projects/${file.project_id}` : "/app"}?file=${file.id}`;

export function FileActions({ file, onDeleted }: { file: StoredFile; onDeleted?: () => void }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<"rename" | "move" | "delete" | null>(null);
  const path = `/documents/${file.id}`;
  const refresh = [keys.files, keys.projects];
  const { data: projects = [] } = useProjects();
  const move = useAction(
    (project_id: string | null) => api(path, { method: "PATCH", body: { project_id } }),
    { refresh, done: "File moved" },
  );
  const rename = useAction((name: string) => api(path, { method: "PATCH", body: { name } }), {
    refresh,
    done: "File renamed",
  });
  const retry = useAction(() => api(`${path}/retry`, { method: "POST" }), { refresh });
  const remove = useAction(
    async () => {
      await api(path, { method: "DELETE" });
      onDeleted?.();
    },
    { refresh, done: "File deleted" },
  );
  const settled = file.status === "ready" || file.status === "failed";

  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Options for ${file.name}`}>
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem disabled={file.status !== "ready"} onSelect={() => router.push(askAbout(file))}>
            <MessageSquare strokeWidth={1.5} />
            Ask about this file
          </MenuItem>
          <MenuItem onSelect={() => setDialog("rename")}>
            <Pencil strokeWidth={1.5} />
            Rename
          </MenuItem>
          {projects.length > 0 && (
            <MenuItem onSelect={() => setDialog("move")}>
              <FolderInput strokeWidth={1.5} />
              Move to project
            </MenuItem>
          )}
          <MenuItem disabled={!settled} onSelect={() => retry.mutate()}>
            <RefreshCw strokeWidth={1.5} />
            Process again
          </MenuItem>
          <MenuItem danger onSelect={() => setDialog("delete")}>
            <Trash2 strokeWidth={1.5} />
            Delete
          </MenuItem>
        </MenuContent>
      </Menu>
      <Dialog open={dialog !== null} onOpenChange={() => setDialog(null)}>
        {dialog === "rename" ? (
          <DialogContent title="Rename file">
            <form
              className="mt-6 grid gap-6"
              onSubmit={(event) => {
                event.preventDefault();
                rename.mutate(String(new FormData(event.currentTarget).get("name")));
                setDialog(null);
              }}
            >
              <Field label="Name" name="name" defaultValue={file.name} maxLength={200} required />
              <div className="flex justify-end gap-2">
                <DialogClose asChild>
                  <Button variant="secondary">Cancel</Button>
                </DialogClose>
                <Button type="submit">Rename</Button>
              </div>
            </form>
          </DialogContent>
        ) : dialog === "move" ? (
          <DialogContent
            title="Move file"
            description="Chats in a project only use the files of that project."
          >
            <ul className="mt-4 grid gap-1">
              {[{ id: null, name: "No project" }, ...projects].map((project) => (
                <li key={project.id}>
                  <button
                    type="button"
                    disabled={project.id === file.project_id}
                    onClick={() => {
                      setDialog(null);
                      move.mutate(project.id);
                    }}
                    className="flex h-11 w-full items-center justify-between gap-3 rounded-sm px-3 text-left text-ink transition-colors duration-150 hover:bg-ink/5 disabled:bg-ink/5"
                  >
                    <span className="truncate">{project.name}</span>
                    {project.id === file.project_id && (
                      <span className="shrink-0 text-sm text-quiet">It is here now</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </DialogContent>
        ) : (
          <DialogContent
            title="Delete this file?"
            description={`${file.name}, its passages and its index will be removed. Answers can no longer use it.`}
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
                Delete file
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
