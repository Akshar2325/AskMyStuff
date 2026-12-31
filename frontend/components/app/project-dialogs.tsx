"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { api } from "@/lib/api";
import { keys, useAction } from "@/lib/queries";
import type { Project } from "@/lib/types";

export function NewProject({
  children,
  onCreated,
}: {
  children: React.ReactNode;
  onCreated?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const create = useAction(
    async (name: string) => {
      const project = await api<Project>("/projects", { method: "POST", body: { name } });
      setOpen(false);
      onCreated?.();
      router.push(`/app/projects/${project.id}`);
    },
    { refresh: [keys.projects] },
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent
        title="New project"
        description="A folder with its own files. Its chats answer from those files and no others."
      >
        <NameForm action="Create project" busy={create.isPending} onSubmit={create.mutate} />
      </DialogContent>
    </Dialog>
  );
}

export function NameForm({
  name,
  action,
  busy,
  placeholder = "Flat move",
  onSubmit,
}: {
  name?: string;
  placeholder?: string;
  action: string;
  busy?: boolean;
  onSubmit: (name: string) => void;
}) {
  return (
    <form
      className="mt-6 grid gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(String(new FormData(event.currentTarget).get("name")));
      }}
    >
      <Field
        label="Name"
        name="name"
        defaultValue={name}
        placeholder={placeholder}
        maxLength={80}
        required
        autoFocus
      />
      <div className="flex justify-end gap-2">
        <DialogClose asChild>
          <Button variant="secondary">Cancel</Button>
        </DialogClose>
        <Button type="submit" disabled={busy}>
          {action}
        </Button>
      </div>
    </form>
  );
}
