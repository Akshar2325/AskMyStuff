"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { api } from "@/lib/api";
import { MEMORY_LIMITS } from "@/lib/memory";
import { keys, useAction } from "@/lib/queries";
import type { Memory } from "@/lib/types";

/** One line of memory as a field, on the Memory page and under an answer. */
export function EditMemory({ memory, onDone }: { memory: Memory; onDone: () => void }) {
  const t = useTranslations("memory");
  const common = useTranslations("common");
  const save = useAction(
    (content: string) => api(`/memories/${memory.id}`, { method: "PATCH", body: { content } }),
    { refresh: [keys.memories] },
  );
  return (
    <form
      className="flex w-full flex-wrap gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const content = String(new FormData(event.currentTarget).get("content"));
        save.mutate(content, { onSuccess: onDone });
      }}
      onKeyDown={(event) => event.key === "Escape" && onDone()}
    >
      <Input
        name="content"
        aria-label={t("edit")}
        className="min-w-0 flex-1 basis-56"
        defaultValue={memory.content}
        maxLength={MEMORY_LIMITS[memory.kind].length}
        required
        autoFocus
      />
      <Button type="submit" className="h-11" disabled={save.isPending}>
        {common("save")}
      </Button>
      <Button variant="ghost" className="h-11" onClick={onDone}>
        {common("cancel")}
      </Button>
    </form>
  );
}
