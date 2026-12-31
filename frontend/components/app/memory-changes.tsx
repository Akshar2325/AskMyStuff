"use client";

import { Brain, ChevronDown, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/misc";
import { Link } from "@/i18n/navigation";
import { answerOf } from "@/lib/chat";
import { useMemories, useMemoryChanges, useUndoMemory } from "@/lib/queries";
import type { ChatMessage, MemoryChange } from "@/lib/types";
import { cn } from "@/lib/utils";
import { EditMemory } from "./memory-line";

const NEAR_THE_END = 300; // pixels. Questions to ask next can have come in between

/**
 * One quiet line under an answer that opens to show what the AI did to memory. A note is written
 * after the answer has ended, so the newest answer asks for it.
 */
export function MemoryChanges({ message, newest }: { message: ChatMessage; newest: boolean }) {
  const t = useTranslations("memory.changes");
  const [open, setOpen] = useState(false);
  const list = useId();
  const id = answerOf(message)?.messageId ?? null;
  const saved = message.parts.find((part) => part.type === "data-memory")?.data;
  const { data } = useMemoryChanges(id, newest && !saved);
  const changes = data ?? saved;
  const box = useRef<HTMLDivElement>(null);
  const late = !!data?.length;
  // It arrives after the answer, so someone who followed that to its end would miss it.
  useEffect(() => {
    if (!late || !box.current) return;
    const scroller = box.current.closest("[role=log]")!.parentElement!;
    const below = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    if (below < NEAR_THE_END) box.current.scrollIntoView({ block: "nearest" });
  }, [late]);
  useEffect(() => {
    if (open) box.current!.scrollIntoView({ block: "nearest" });
  }, [open]);
  if (!id || !changes?.length) return null;
  return (
    <div ref={box} className="enter mt-1 scroll-mb-4 text-sm print:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={list}
        onClick={() => setOpen(!open)}
        className="-ml-2 flex max-w-full items-center gap-2 rounded-sm px-2 py-1.5 text-quiet transition-colors duration-150 hover:bg-ink/5 hover:text-ink"
      >
        <Brain className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
        <span className="truncate">{t("title")}</span>
        <ChevronDown
          className={cn("size-4 shrink-0 transition-transform duration-200", open && "rotate-180")}
          strokeWidth={1.5}
          aria-hidden
        />
      </button>
      {open && (
        <div id={list} className="mt-1 rounded-md border border-hairline">
          <ul className="stagger divide-y divide-hairline">
            {changes.map((change, index) => (
              <Change key={index} change={change} messageId={id} index={index} />
            ))}
          </ul>
          <p className="border-t border-hairline px-4 py-2.5">
            <Link
              href="/app/memory"
              className="text-ink underline decoration-border-strong underline-offset-4 hover:decoration-ink"
            >
              {t("open")}
            </Link>
          </p>
        </div>
      )}
    </div>
  );
}

function Change({
  change,
  messageId,
  index,
}: {
  change: MemoryChange;
  messageId: string;
  index: number;
}) {
  const t = useTranslations("memory");
  const [editing, setEditing] = useState(false);
  const { data: memories } = useMemories();
  const undo = useUndoMemory(messageId);
  const { action, undone, old_text: before } = change;
  // What the line says now, because it can have been edited or deleted since.
  const now = memories?.find((memory) => memory.id === change.id);
  const text = (action === "removed" ? before : change.text) ?? "";
  const same = action === "removed" ? !now : now?.content === text;
  const edited = action !== "removed" && now !== undefined && !same;
  const state = undone
    ? t("changes.undone")
    : !memories || same
      ? null
      : edited
        ? t("changes.edited")
        : action === "removed"
          ? t("changes.back")
          : t("changes.gone");

  if (editing && now) {
    return (
      <li className="px-4 py-3">
        <EditMemory memory={now} onDone={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 pr-2 pl-4">
      <div className="min-w-0 flex-1 basis-56 py-1">
        <p className="text-quiet">{state ?? t(`changes.${action}`)}</p>
        {action === "changed" && !undone && !edited && (
          <p className="break-words text-quiet line-through">{before}</p>
        )}
        <p
          className={cn(
            "break-words text-ink",
            (undone ? action === "added" : action === "removed") && "text-quiet line-through",
          )}
        >
          {edited && !undone ? now.content : undone && action === "changed" ? before : text}
        </p>
      </div>
      {memories && !undone && (
        <div className="-ml-2 flex items-center">
          {now && action !== "removed" && (
            <Tip label={t("edit")}>
              <Button
                variant="ghost"
                size="icon"
                className="text-quiet"
                onClick={() => setEditing(true)}
                aria-label={t("editThis", { text: now.content })}
              >
                <Pencil strokeWidth={1.5} />
              </Button>
            </Tip>
          )}
          {same && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => undo.mutate(index)}
              disabled={undo.isPending}
              aria-label={t("changes.undoThis", { text })}
            >
              {t("changes.undo")}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
