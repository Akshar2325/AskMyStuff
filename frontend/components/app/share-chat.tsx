"use client";

import { Check, Copy, ExternalLink, FileText, Link2, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/misc";
import { answerOf } from "@/lib/chat";
import { useShare, useShareChat, useTurnOffShare } from "@/lib/queries";
import type { ChatMessage, OwnShare } from "@/lib/types";
import { useMedia } from "@/lib/use-media";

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
  const files = new Set(
    messages.flatMap((message) => answerOf(message)?.citations.map((c) => c.document_name) ?? []),
  );
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" disabled={busy}>
          <Link2 strokeWidth={1.5} />
          Share
        </Button>
      </DialogTrigger>
      <DialogContent title="Share this chat">
        <Content threadId={threadId} files={[...files]} />
      </DialogContent>
    </Dialog>
  );
}

function Content({ threadId, files }: { threadId: string; files: string[] }) {
  const { data: share, error } = useShare(threadId);
  const create = useShareChat(threadId);
  if (error) return <p className="mt-4">{error.message}</p>;
  if (share === undefined) return <Skeleton className="mt-5 h-40" />;
  if (share) return <LinkIsOn share={share} files={files} />;
  return (
    <div className="mt-2 grid gap-5 text-sm leading-relaxed">
      <p>Everyone with the link can read a copy of this chat as it is now, without an account.</p>
      <Visible files={files} />
      <p>
        Your name, your email, the files themselves and everything you write later stay private. You
        can turn the link off at any time.
      </p>
      <Button
        className="justify-self-end"
        onClick={() => create.mutate()}
        disabled={create.isPending}
      >
        <Link2 strokeWidth={1.5} />
        Create link
      </Button>
    </div>
  );
}

/** Said with the real names, because people forget that a chat gives them away. */
function Visible({ files }: { files: string[] }) {
  if (!files.length)
    return <p>They see the title, your questions and the answers. No file is quoted in it.</p>;
  return (
    <div className="rounded-md bg-cream p-4 text-ink">
      <p>
        They see the title, your questions and the answers. They also see the names of these files
        and the lines quoted from them:
      </p>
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
  const update = useShareChat(share.thread_id, "The link shows the chat as it is now");
  const turnOff = useTurnOffShare(share.thread_id);
  const phone = useMedia("(pointer: coarse)");
  const date = new Date(share.updated_at).toLocaleDateString(undefined, { dateStyle: "long" });
  return (
    <div className="mt-2 grid gap-5 text-sm leading-relaxed">
      <p>Everyone with this link can read the copy you made on {date}.</p>
      <div className="flex gap-2">
        <Input
          readOnly
          aria-label="Link to the shared chat"
          value={share.url}
          onFocus={(event) => event.currentTarget.select()}
          className="min-w-0 flex-1 truncate"
        />
        <CopyLink url={share.url} className="h-11" />
      </div>
      {share.outdated ? (
        <>
          <p>
            This chat has changed since then. The link still shows the older copy until you update
            it.
          </p>
          <Visible files={files} />
          <Button
            variant="secondary"
            className="justify-self-start"
            onClick={() => update.mutate()}
            disabled={update.isPending}
          >
            Update link
          </Button>
        </>
      ) : (
        <p>What you write from now on is not in it, until you update the link here.</p>
      )}
      <div className="flex flex-wrap items-center gap-1 border-t border-hairline pt-5">
        <Button
          variant="secondary"
          className="mr-auto text-danger"
          onClick={() => turnOff.mutate()}
          disabled={turnOff.isPending}
        >
          Turn off link
        </Button>
        {phone && "share" in navigator && (
          <Button
            variant="ghost"
            className="px-2.5"
            // Closing the sheet without sending is not a problem to report.
            onClick={() => navigator.share({ title: share.title, url: share.url }).catch(() => {})}
          >
            <Send strokeWidth={1.5} />
            Send
          </Button>
        )}
        <Button asChild variant="ghost" className="px-2.5">
          <a href={share.url} target="_blank">
            <ExternalLink strokeWidth={1.5} />
            Open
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
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant={small ? "ghost" : "primary"}
      size={small ? "icon" : "md"}
      className={className}
      aria-label={small ? "Copy link" : undefined}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          toast.error("Your browser did not allow copying. Open the link and copy its address.");
        }
      }}
    >
      {copied ? (
        <Check key="done" className={small ? "pop text-success" : "pop"} strokeWidth={2} />
      ) : (
        <Copy strokeWidth={1.5} />
      )}
      {!small && (copied ? "Copied" : "Copy link")}
      <span role="status" className="sr-only">
        {copied && "Link copied"}
      </span>
    </Button>
  );
}
