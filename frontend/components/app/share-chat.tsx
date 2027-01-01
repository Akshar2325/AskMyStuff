"use client";

import { Check, Copy, ExternalLink, FileText, Link2, Send } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/misc";
import { useErrorText } from "@/lib/api-text";
import { answerOf } from "@/lib/chat";
import { useShare, useShareChat, useTurnOffShare } from "@/lib/queries";
import type { ChatMessage, OwnShare } from "@/lib/types";
import { useMedia } from "@/lib/use-media";
import { ShareAddress, ShortName } from "./share-address";

/** "Share" above a chat: a link to a copy of it, which can be updated and turned off here. */
export function ShareChat({
  threadId,
  messages,
  busy,
}: {
  threadId: string;
  messages: ChatMessage[];
  /** An answer is being written, so the chat is not complete yet. */
  busy: boolean;
}) {
  const t = useTranslations("share");
  const files = new Set(
    messages.flatMap((message) => answerOf(message)?.citations.map((c) => c.document_name) ?? []),
  );
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" disabled={busy}>
          <Link2 strokeWidth={1.5} />
          {t("action")}
        </Button>
      </DialogTrigger>
      <DialogContent title={t("title")}>
        <Content threadId={threadId} files={[...files]} />
      </DialogContent>
    </Dialog>
  );
}

function Content({ threadId, files }: { threadId: string; files: string[] }) {
  const t = useTranslations("share");
  const errorText = useErrorText();
  const { data: share, error } = useShare(threadId);
  const create = useShareChat(threadId);
  if (error) return <p className="mt-4">{errorText(error)}</p>;
  if (share === undefined) return <Skeleton className="mt-5 h-40" />;
  if (share) return <LinkIsOn share={share} files={files} />;
  return (
    <div className="mt-2 grid gap-5 text-sm leading-relaxed">
      <p>{t("text")}</p>
      <Visible files={files} />
      <p>{t("hidden")}</p>
      <Button
        className="justify-self-end"
        onClick={() => create.mutate()}
        disabled={create.isPending}
      >
        <Link2 strokeWidth={1.5} />
        {t("create")}
      </Button>
    </div>
  );
}

/** Said with the real names, because people forget that a chat gives them away. */
function Visible({ files }: { files: string[] }) {
  const t = useTranslations("share");
  if (!files.length) return <p>{t("visibleNoFiles")}</p>;
  return (
    <div className="rounded-md bg-cream p-4 text-ink">
      <p>{t("visible")}</p>
      <ul className="mt-2.5 grid max-h-32 gap-1.5 overflow-y-auto">
        {files.map((name) => (
          <li key={name} className="flex gap-2 font-medium">
            <FileText className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} aria-hidden />
            <span className="min-w-0 break-words">{name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LinkIsOn({ share, files }: { share: OwnShare; files: string[] }) {
  const t = useTranslations("share");
  const format = useFormatter();
  const update = useShareChat(share.thread_id, t("updated"));
  const turnOff = useTurnOffShare(share.thread_id);
  const phone = useMedia("(pointer: coarse)");
  const [onOwn, setOnOwn] = useState(true);
  const own = onOwn ? share.own : null;
  const url = own?.url ?? share.url;
  const date = format.dateTime(new Date(share.updated_at), { dateStyle: "long" });
  return (
    <div className="mt-2 grid gap-5 text-sm leading-relaxed">
      <p>{t("on", { date })}</p>
      {share.own && <ShareAddress host={share.own.host} own={onOwn} onChange={setOnOwn} />}
      <div className="flex gap-2">
        <Input
          readOnly
          aria-label={t("label")}
          value={url}
          onFocus={(event) => event.currentTarget.select()}
          className="min-w-0 flex-1 truncate"
        />
        <CopyLink url={url} className="h-11" />
      </div>
      {own && <ShortName key={own.name} threadId={share.thread_id} own={own} />}
      {share.outdated ? (
        <>
          <p>{t("outdated")}</p>
          <Visible files={files} />
          <Button
            variant="secondary"
            className="justify-self-start"
            onClick={() => update.mutate()}
            disabled={update.isPending}
          >
            {t("update")}
          </Button>
        </>
      ) : (
        <p>{t("current")}</p>
      )}
      <div className="flex flex-wrap items-center gap-1 border-t border-hairline pt-5">
        <Button
          variant="secondary"
          className="mr-auto text-danger"
          onClick={() => turnOff.mutate()}
          disabled={turnOff.isPending}
        >
          {t("turnOff")}
        </Button>
        {phone && "share" in navigator && (
          <Button
            variant="ghost"
            className="px-2.5"
            // Closing the sheet without sending is not a problem to report.
            onClick={() => navigator.share({ title: share.title, url }).catch(() => {})}
          >
            <Send strokeWidth={1.5} />
            {t("send")}
          </Button>
        )}
        <Button asChild variant="ghost" className="px-2.5">
          <a href={url} target="_blank">
            <ExternalLink strokeWidth={1.5} />
            {t("open")}
          </a>
        </Button>
      </div>
    </div>
  );
}

/** Copies a link and says so. Small is an icon only, for lists. */
export function CopyLink({
  url,
  small,
  className,
}: {
  url: string;
  small?: boolean;
  className?: string;
}) {
  const t = useTranslations("share");
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant={small ? "ghost" : "primary"}
      size={small ? "icon" : "md"}
      className={className}
      aria-label={small ? t("copy") : undefined}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          toast.error(t("copyFailed"));
        }
      }}
    >
      {copied ? (
        <Check key="done" className={small ? "pop text-success" : "pop"} strokeWidth={2} />
      ) : (
        <Copy strokeWidth={1.5} />
      )}
      {!small && t(copied ? "copied" : "copy")}
      <span role="status" className="sr-only">
        {copied && t("linkCopied")}
      </span>
    </Button>
  );
}
