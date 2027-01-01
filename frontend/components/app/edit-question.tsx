"use client";

import { Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { QUESTION } from "@/components/answer-text";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/misc";
import { cn } from "@/lib/utils";

/** The last question, which can be changed and asked again. */
export function EditableQuestion({
  text,
  draft,
  onDraft,
  onSend,
}: {
  text: string;
  /** What is typed so far, or null while nothing is being changed. */
  draft: string | null;
  onDraft: (text: string | null) => void;
  onSend: (text: string) => void;
}) {
  const t = useTranslations("chat.edit");
  const common = useTranslations("common");
  const button = useRef<HTMLButtonElement>(null);
  const [cancelled, setCancelled] = useState(false);
  // The button was gone while the question was open.
  useEffect(() => {
    if (cancelled) button.current?.focus();
  }, [cancelled]);

  if (draft === null)
    return (
      <div className="group/question">
        <div className={cn("sent", QUESTION)}>{text}</div>
        <div className="mt-1 -mb-9 flex justify-end pointer-fine:opacity-0 pointer-fine:transition-opacity pointer-fine:duration-150 pointer-fine:group-focus-within/question:opacity-100 pointer-fine:group-hover/question:opacity-100 print:hidden">
          <Tip label={t("action")}>
            <Button
              ref={button}
              variant="ghost"
              size="icon"
              className="size-8 text-quiet"
              aria-label={t("action")}
              onClick={() => {
                setCancelled(false);
                onDraft(text);
              }}
            >
              <Pencil strokeWidth={1.5} />
            </Button>
          </Tip>
        </div>
      </div>
    );

  const changed = draft.trim();
  const send = () => changed && onSend(changed);
  const cancel = () => {
    setCancelled(true);
    onDraft(null);
  };
  return (
    <form
      className="enter ml-auto w-full max-w-[85%] rounded-lg border border-border-strong bg-canvas transition-colors duration-150 focus-within:border-ink"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <textarea
        value={draft}
        onChange={(event) => onDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") cancel();
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            send();
          }
        }}
        onFocus={(event) => event.target.setSelectionRange(draft.length, draft.length)}
        rows={1}
        maxLength={4000}
        autoFocus
        aria-label={t("label")}
        aria-describedby="edit-hint"
        className="block field-sizing-content max-h-52 min-h-12 w-full resize-none bg-transparent px-4 pt-3 text-base leading-relaxed text-ink focus-visible:outline-none"
      />
      <div className="flex flex-wrap items-center justify-end gap-2 p-2">
        <p id="edit-hint" className="min-w-40 flex-1 px-2 text-xs text-quiet">
          {t("hint")}
        </p>
        <Button variant="ghost" size="sm" onClick={cancel}>
          {common("cancel")}
        </Button>
        <Button type="submit" size="sm" disabled={!changed}>
          {t("send")}
        </Button>
      </div>
    </form>
  );
}
