"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { EditMemory } from "@/components/app/memory-line";
import { Page } from "@/components/app/shell";
import { Bar } from "@/components/app/usage";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { Skeleton, Switch } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { useErrorText } from "@/lib/api-text";
import { MEMORY_LIMITS } from "@/lib/memory";
import { keys, useAccount, useAction, useMemories } from "@/lib/queries";
import type { Account, Memory } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function MemoryPage() {
  const t = useTranslations("memory");
  const errorText = useErrorText();
  const { data: account } = useAccount();
  const { data: memories, error } = useMemories();
  const client = useQueryClient();
  const change = useAction(async (body: Partial<Account>) => {
    const updated = await api<Account>("/account", { method: "PATCH", body });
    client.setQueryData(keys.account, updated);
  });
  const clear = useAction(() => api("/memories", { method: "DELETE" }), {
    refresh: [keys.memories],
    done: t("cleared"),
  });
  const on = account?.memory_enabled ?? true;
  const auto = on && (account?.memory_auto ?? true);

  return (
    <Page title={t("title")} intro={t("intro")}>
      <div className="rounded-lg bg-surface-soft px-5">
        <Setting
          label={t("use")}
          text={t(on ? "on" : "off")}
          checked={on}
          disabled={!account || change.isPending}
          onChange={(memory_enabled) => change.mutate({ memory_enabled })}
        />
        <Setting
          label={t("auto.label")}
          text={t(auto ? "auto.on" : "auto.off")}
          checked={auto}
          disabled={!account || !on || change.isPending}
          onChange={(memory_auto) => change.mutate({ memory_auto })}
        />
      </div>
      {account && (
        <p className="mt-4 px-5 text-sm break-words text-quiet">
          {on ? t("account", { name: account.name, email: account.email }) : t("noAccount")}
        </p>
      )}

      <div className="mt-8">
        {error && <p role="alert">{errorText(error)}</p>}
        {!memories && !error && <Skeleton className="h-40" />}
        {memories &&
          (["about", "work"] as const).map((kind) => (
            <Lines
              key={kind}
              kind={kind}
              on={on}
              memories={memories.filter((memory) => memory.kind === kind)}
            />
          ))}
      </div>
      {memories && memories.length > 0 && (
        <div className="border-t border-hairline pt-6">
          <Confirm
            title={t("deleteAllTitle")}
            description={t("deleteAllText")}
            action={t("deleteAll")}
            onConfirm={() => clear.mutate()}
          >
            <Button variant="secondary" className="text-danger">
              {t("deleteAll")}
            </Button>
          </Confirm>
        </div>
      )}
    </Page>
  );
}

function Setting({
  label,
  text,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  text: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 border-b border-hairline py-5 last:border-b-0">
      <div>
        <p id={id} className="font-medium text-ink">
          {label}
        </p>
        <p id={`${id}-text`} className="mt-1 text-sm">
          {text}
        </p>
      </div>
      <Switch
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
        aria-labelledby={id}
        aria-describedby={`${id}-text`}
      />
    </div>
  );
}

/** One group: what it is for and how full it is, a field to add a line, and the lines. */
function Lines({ kind, on, memories }: { kind: Memory["kind"]; on: boolean; memories: Memory[] }) {
  const t = useTranslations("memory");
  const common = useTranslations("common");
  const title = useId();
  const limit = MEMORY_LIMITS[kind];
  const add = useAction(
    (content: string) => api("/memories", { method: "POST", body: { content, kind } }),
    { refresh: [keys.memories] },
  );
  return (
    <section
      aria-labelledby={title}
      className="grid gap-5 border-t border-hairline py-8 lg:grid-cols-[2fr_3fr] lg:gap-10"
    >
      <div>
        <h2 id={title} className="text-title-sm">
          {t(`${kind}.title`)}
        </h2>
        <p className="mt-1 text-sm text-quiet">{t(`${kind}.text`)}</p>
        <div className="mt-4">
          <Bar label={t("room")} value={{ used: memories.length, limit: limit.lines }} />
        </div>
      </div>
      <div className="min-w-0">
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const content = String(new FormData(form).get("content"));
            add.mutate(content, { onSuccess: () => form.reset() });
          }}
        >
          <Input
            name="content"
            aria-label={t(`${kind}.label`)}
            placeholder={t(`${kind}.example`)}
            maxLength={limit.length}
            required
          />
          <Button type="submit" className="h-11" disabled={add.isPending}>
            {common("add")}
          </Button>
        </form>
        {memories.length === 0 ? (
          <p className="mt-4 text-sm leading-relaxed">{t(`${kind}.empty`)}</p>
        ) : (
          <ul className={cn("mt-3 divide-y divide-hairline", !on && "[&_[data-line]]:text-quiet")}>
            {memories.map((memory) => (
              <MemoryRow key={memory.id} memory={memory} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function MemoryRow({ memory }: { memory: Memory }) {
  const t = useTranslations("memory");
  const format = useFormatter();
  const [editing, setEditing] = useState(false);
  const remove = useAction(() => api(`/memories/${memory.id}`, { method: "DELETE" }), {
    refresh: [keys.memories],
  });
  if (editing) {
    return (
      <li className="py-2">
        <EditMemory memory={memory} onDone={() => setEditing(false)} />
      </li>
    );
  }
  const date = format.dateTime(new Date(memory.updated_at), { dateStyle: "medium" });
  return (
    <li className="flex items-start gap-1 py-3">
      <div className="min-w-0 flex-1">
        <p data-line className="break-words text-ink">
          {memory.content}
        </p>
        <p className="mt-0.5 text-sm text-quiet">{t(memory.by_ai ? "byAi" : "byYou", { date })}</p>
      </div>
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
        disabled={remove.isPending}
        aria-label={t("deleteThis", { text: memory.content })}
      >
        <Trash2 strokeWidth={1.5} />
      </Button>
    </li>
  );
}
