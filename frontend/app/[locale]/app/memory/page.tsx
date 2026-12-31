"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Page } from "@/components/app/shell";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { Skeleton, Switch } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { keys, useAccount, useAction, useMemories } from "@/lib/queries";
import type { Account, Memory } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function MemoryPage() {
  const t = useTranslations("memory");
  const common = useTranslations("common");
  const { data: account } = useAccount();
  const { data: memories } = useMemories();
  const client = useQueryClient();
  const refresh = [keys.memories];
  const toggle = useAction(async (memory_enabled: boolean) => {
    const updated = await api<Account>("/account", { method: "PATCH", body: { memory_enabled } });
    client.setQueryData(keys.account, updated);
  });
  const add = useAction(
    (content: string) => api("/memories", { method: "POST", body: { content } }),
    {
      refresh,
    },
  );
  const clear = useAction(() => api("/memories", { method: "DELETE" }), {
    refresh,
    done: t("cleared"),
  });
  const on = account?.memory_enabled ?? true;

  return (
    <Page title={t("title")} intro={t("intro")}>
      <div className="flex items-center justify-between gap-4 rounded-lg bg-surface-soft p-5">
        <div>
          <p id="memory-label" className="font-medium text-ink">
            {t("use")}
          </p>
          <p className="mt-1 text-sm">{t(on ? "on" : "off")}</p>
        </div>
        <Switch
          checked={on}
          disabled={toggle.isPending}
          onCheckedChange={(value) => toggle.mutate(value)}
          aria-labelledby="memory-label"
        />
      </div>

      <form
        className="mt-8 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          add.mutate(String(new FormData(form).get("content")), { onSuccess: () => form.reset() });
        }}
      >
        <Input
          name="content"
          aria-label={t("label")}
          placeholder={t("example")}
          maxLength={300}
          required
        />
        <Button type="submit" className="h-11" disabled={add.isPending}>
          {common("add")}
        </Button>
      </form>

      {!memories && <Skeleton className="mt-6 h-14" />}
      {memories?.length === 0 && <p className="mt-6">{t("empty")}</p>}
      {memories && memories.length > 0 && (
        <>
          <ul
            className={cn(
              "mt-6 divide-y divide-hairline border-y border-hairline",
              !on && "[&_span]:text-quiet",
            )}
          >
            {memories.map((memory) => (
              <MemoryRow key={memory.id} memory={memory} />
            ))}
          </ul>
          <Confirm
            title={t("deleteAllTitle")}
            description={t("deleteAllText")}
            action={t("deleteAll")}
            onConfirm={() => clear.mutate()}
          >
            <Button variant="ghost" className="mt-4 text-danger hover:text-danger">
              {t("deleteAll")}
            </Button>
          </Confirm>
        </>
      )}
    </Page>
  );
}

function MemoryRow({ memory }: { memory: Memory }) {
  const t = useTranslations("memory");
  const common = useTranslations("common");
  const [editing, setEditing] = useState(false);
  const path = `/memories/${memory.id}`;
  const refresh = [keys.memories];
  const edit = useAction((content: string) => api(path, { method: "PATCH", body: { content } }), {
    refresh,
  });
  const remove = useAction(() => api(path, { method: "DELETE" }), { refresh });

  if (editing) {
    return (
      <li className="py-2">
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            edit.mutate(String(new FormData(event.currentTarget).get("content")), {
              onSuccess: () => setEditing(false),
            });
          }}
          onKeyDown={(event) => event.key === "Escape" && setEditing(false)}
        >
          <Input
            name="content"
            aria-label={t("edit")}
            defaultValue={memory.content}
            maxLength={300}
            required
            autoFocus
          />
          <Button type="submit" className="h-11">
            {common("save")}
          </Button>
          <Button variant="ghost" className="h-11" onClick={() => setEditing(false)}>
            {common("cancel")}
          </Button>
        </form>
      </li>
    );
  }
  return (
    <li className="flex min-h-14 items-center gap-1 py-2">
      <span className="min-w-0 flex-1 break-words text-ink">{memory.content}</span>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => setEditing(true)}
        aria-label={t("editThis", { text: memory.content })}
      >
        <Pencil strokeWidth={1.5} />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => remove.mutate()}
        aria-label={t("deleteThis", { text: memory.content })}
      >
        <Trash2 strokeWidth={1.5} />
      </Button>
    </li>
  );
}
