"use client";

import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useDeferredValue, useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { Link, useRouter } from "@/i18n/navigation";
import { markQuotes } from "@/lib/citations";
import { useFoundChats, useThreads } from "@/lib/queries";
import { cn } from "@/lib/utils";

const RECENT = 6;

/** Finds a chat by its title or by anything said in it. Without words it lists the newest. */
export function SearchChats({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("shell.search");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t("title")} className="max-w-xl">
        <Finder onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function Finder({ onDone }: { onDone: () => void }) {
  const t = useTranslations("shell.search");
  const router = useRouter();
  const [text, setText] = useState("");
  const words = useDeferredValue(text.trim());
  const { data: recent = [] } = useThreads();
  const { data: found, isFetching } = useFoundChats(words);
  const chats = words ? found : recent.slice(0, RECENT).map((chat) => ({ ...chat, snippet: null }));

  return (
    <form
      role="search"
      className="mt-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!chats?.length || isFetching) return;
        router.push(`/app/chat/${chats[0].id}`);
        onDone();
      }}
    >
      <div className="relative">
        <Search
          className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-quiet"
          strokeWidth={1.5}
          aria-hidden
        />
        <Input
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label={t("label")}
          placeholder={t("placeholder")}
          maxLength={200}
          autoFocus
          className="pl-10"
        />
      </div>
      <p role="status" className="mt-5 text-xs font-medium text-quiet">
        {!words
          ? t("recent")
          : chats
            ? chats.length === 0
              ? t("none")
              : t("found", { count: chats.length })
            : t("searching")}
      </p>
      <ul className={cn("mt-1 -mx-2.5 transition-opacity", isFetching && "opacity-60")}>
        {chats?.map((chat) => (
          <li key={chat.id}>
            <Link
              href={`/app/chat/${chat.id}`}
              onClick={onDone}
              className="block rounded-sm px-2.5 py-2 text-sm transition-colors duration-150 hover:bg-ink/5"
            >
              <span className="block truncate font-medium text-ink">
                <Marked text={chat.title} words={words} />
              </span>
              {chat.snippet && (
                <span className="mt-0.5 block break-words text-quiet">
                  <Marked text={chat.snippet} words={words} />
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </form>
  );
}

function Marked({ text, words }: { text: string; words: string }) {
  const at = words ? text.toLowerCase().indexOf(words.toLowerCase()) : -1;
  if (at < 0) return text;
  return markQuotes(text, [text.slice(at, at + words.length)]).map((piece, index) =>
    piece.marked ? (
      <mark key={index} className="highlight">
        {piece.text}
      </mark>
    ) : (
      piece.text
    ),
  );
}
