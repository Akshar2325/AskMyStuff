"use client";

import {
  FolderInput,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { keys, useAction, useLinksQuoting, useProjects } from "@/lib/queries";
import type { StoredFile } from "@/lib/types";

/** A file in a project is asked about inside that project. */
export const askAbout = (file: StoredFile) =>
  `${file.project_id ? `/app/projects/${file.project_id}` : "/app"}?file=${file.id}`;

export function FileActions({ file, onDeleted }: { file: StoredFile; onDeleted?: () => void }) {
  const t = useTranslations("files");
  const common = useTranslations("common");
  const router = useRouter();
  const [dialog, setDialog] = useState<"rename" | "move" | "delete" | null>(null);
  const path = `/documents/${file.id}`;
  const refresh = [keys.files, keys.projects];
  const { data: projects = [] } = useProjects();
  const move = useAction(
    (project_id: string | null) => api(path, { method: "PATCH", body: { project_id } }),
    { refresh, done: t("moved") },
  );
  const rename = useAction((name: string) => api(path, { method: "PATCH", body: { name } }), {
    refresh,
    done: t("renamed"),
  });
  const retry = useAction(() => api(`${path}/retry`, { method: "POST" }), { refresh });
  const remove = useAction(
    async () => {
      await api(path, { method: "DELETE" });
      onDeleted?.();
    },
    { refresh, done: t("deleted") },
  );
  const settled = file.status === "ready" || file.status === "failed";

  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t("options", { name: file.name })}>
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem disabled={file.status !== "ready"} onSelect={() => router.push(askAbout(file))}>
            <MessageSquare strokeWidth={1.5} />
            {t("ask")}
          </MenuItem>
          <MenuItem onSelect={() => setDialog("rename")}>
            <Pencil strokeWidth={1.5} />
            {common("rename")}
          </MenuItem>
          {projects.length > 0 && (
            <MenuItem onSelect={() => setDialog("move")}>
              <FolderInput strokeWidth={1.5} />
              {t("move")}
            </MenuItem>
          )}
          <MenuItem disabled={!settled} onSelect={() => retry.mutate()}>
            <RefreshCw strokeWidth={1.5} />
            {t("again")}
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
            <form
              className="mt-6 grid gap-6"
              onSubmit={(event) => {
                event.preventDefault();
                rename.mutate(String(new FormData(event.currentTarget).get("name")));
                setDialog(null);
              }}
            >
              <Field
                label={t("name")}
                name="name"
                defaultValue={file.name}
                maxLength={200}
                required
              />
              <div className="flex justify-end gap-2">
                <DialogClose asChild>
                  <Button variant="secondary">{common("cancel")}</Button>
                </DialogClose>
                <Button type="submit">{common("rename")}</Button>
              </div>
            </form>
          </DialogContent>
        ) : dialog === "move" ? (
          <DialogContent title={t("moveTitle")} description={t("moveText")}>
            <ul className="mt-4 grid gap-1">
              {[{ id: null, name: t("noProject") }, ...projects].map((project) => (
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
                      <span className="shrink-0 text-sm text-quiet">{t("hereNow")}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </DialogContent>
        ) : (
          <DialogContent
            title={t("deleteTitle")}
            description={t("deleteText", { name: file.name })}
          >
            <QuotedInLinks file={file} />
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

/** Said before the file is gone, because a shared copy keeps the lines it quotes. */
function QuotedInLinks({ file }: { file: StoredFile }) {
  const t = useTranslations("files");
  const { data } = useLinksQuoting(file.id);
  if (!data?.count) return null;
  return (
    <p
      role="status"
      className="enter mt-4 rounded-md bg-cream p-4 text-sm leading-relaxed text-ink"
    >
      {t("deleteQuoted", { count: data.count })}
    </p>
  );
}
