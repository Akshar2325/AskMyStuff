"use client";

import { ExternalLink, Link2Off } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Skeleton, Tip } from "@/components/ui/misc";
import { useShares, useTurnOffAllShares, useTurnOffShare } from "@/lib/queries";
import type { Share } from "@/lib/types";
import { CopyLink } from "./share-chat";

/** Every link that is on, so that none is forgotten. */
export function SharedLinks() {
  const { data: shares, error } = useShares();
  const turnOffAll = useTurnOffAllShares();
  if (error) return <p>{error.message}</p>;
  if (!shares) return <Skeleton className="h-16" />;
  if (!shares.length)
    return <p className="leading-relaxed">No link is on. “Share” above a chat makes one.</p>;
  return (
    <>
      <ul className="-mt-3">
        {shares.map((share) => (
          <Row key={share.thread_id} share={share} />
        ))}
      </ul>
      {shares.length > 1 && (
        <Confirm
          title="Turn off all links?"
          description="Nobody can open these pages any more. Your chats stay as they are."
          action="Turn all off"
          onConfirm={() => turnOffAll.mutate()}
        >
          <Button variant="secondary" className="mt-5 text-danger">
            Turn all off
          </Button>
        </Confirm>
      )}
    </>
  );
}

function Row({ share }: { share: Share }) {
  const turnOff = useTurnOffShare(share.thread_id);
  const date = new Date(share.updated_at).toLocaleDateString(undefined, { dateStyle: "long" });
  return (
    <li className="flex items-center gap-1 border-b border-hairline py-3 last:border-b-0 last:pb-0">
      <div className="min-w-0 flex-1 pr-2">
        <p className="truncate font-medium text-ink" title={share.title}>
          {share.title}
        </p>
        <p className="text-sm text-quiet">Copy of {date}</p>
      </div>
      <Tip label="Open">
        <Button asChild variant="ghost" size="icon">
          <a href={share.url} target="_blank" aria-label={`Open ${share.title}`}>
            <ExternalLink strokeWidth={1.5} />
          </a>
        </Button>
      </Tip>
      <CopyLink url={share.url} small />
      <Tip label="Turn off">
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Turn off the link to ${share.title}`}
          onClick={() => turnOff.mutate()}
          disabled={turnOff.isPending}
        >
          <Link2Off strokeWidth={1.5} />
        </Button>
      </Tip>
    </li>
  );
}
