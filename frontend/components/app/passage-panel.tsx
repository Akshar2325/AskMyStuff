"use client";

import { ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/misc";
import { citationPlace, markQuotes } from "@/lib/citations";
import { originalFile } from "@/lib/files";
import { usePassage } from "@/lib/queries";
import type { Citation } from "@/lib/types";
import { useMedia } from "@/lib/use-media";

export type OpenPassage = { citations: Citation[]; index: number };

type Props = {
  open: OpenPassage;
  onMove: (index: number) => void;
  onClose: () => void;
};

/** The cited passage in its file: a side panel on wide screens, a drawer on small ones. */
export function PassagePanel(props: Props) {
  const wide = useMedia("(min-width: 1100px)");
  if (wide) {
    return (
      <aside
        aria-label="Source"
        className="w-[420px] shrink-0 animate-[panel-in_220ms_var(--ease-out)] border-l border-hairline"
      >
        <Content {...props} />
      </aside>
    );
  }
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && props.onClose()}>
      <DialogContent title="Source" side="right">
        <Content {...props} />
      </DialogContent>
    </Dialog>
  );
}

function Content({ open: { citations, index }, onMove, onClose }: Props) {
  const citation = citations[index];
  const { data: passage, error } = usePassage(citation.document_id, citation.chunk_id);
  const mark = useRef<HTMLElement>(null);
  const original = originalFile(
    { id: citation.document_id, name: citation.document_name },
    citation.page_start,
  );

  useEffect(() => {
    if (passage) mark.current?.scrollIntoView({ block: "center" });
  }, [passage, citation]);

  return (
    <div className="flex h-full flex-col bg-canvas">
      <div className="flex items-start gap-2 border-b border-hairline p-4 pl-6">
        <div className="min-w-0 flex-1 pt-1">
          <Link
            href={`/app/files/${citation.document_id}`}
            className="font-medium break-words text-ink underline-offset-4 hover:underline"
          >
            {citation.document_name}
          </Link>
          <p className="mt-0.5 text-sm text-quiet">{citationPlace(citation)}</p>
          {!error && (
            <a
              href={original.href}
              target="_blank"
              className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-ink underline underline-offset-4"
            >
              {original.label}
              {citation.page_start && ` at page ${citation.page_start}`}
              <ExternalLink className="size-3.5" strokeWidth={1.5} aria-hidden />
            </a>
          )}
        </div>
        <Button variant="ghost" size="icon" aria-label="Close source" onClick={onClose}>
          <X strokeWidth={1.5} />
        </Button>
      </div>
      <div
        tabIndex={0}
        role="region"
        aria-label="Passage"
        className="min-h-0 flex-1 overflow-y-auto px-6 py-8 font-file text-[17px] leading-[1.65]"
      >
        {error && (
          <p className="font-sans text-base">
            This passage is gone. The file was deleted or processed again since this answer.
          </p>
        )}
        {!passage && !error && (
          <div className="grid gap-3">
            <Skeleton className="h-4" />
            <Skeleton className="h-4" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        )}
        {passage && (
          <div key={passage.chunk_id}>
            {passage.before && <Around text={`…${passage.before.slice(-280)}`} />}
            {passage.section && (
              <p className="mb-3 text-xl font-medium text-ink">
                {passage.section.split(" > ").at(-1)}
              </p>
            )}
            <p className="break-words whitespace-pre-line text-ink">
              {markQuotes(passage.content, citation.quotes).map((piece, i, pieces) =>
                piece.marked ? (
                  <mark
                    key={i}
                    ref={pieces.findIndex((other) => other.marked) === i ? mark : undefined}
                    className="highlight highlight-draw"
                  >
                    {piece.text}
                  </mark>
                ) : (
                  piece.text
                ),
              )}
            </p>
            {passage.after && <Around text={`${passage.after.slice(0, 280)}…`} className="mt-6" />}
          </div>
        )}
      </div>
      {citations.length > 1 && (
        <div className="flex items-center justify-between border-t border-hairline p-3 pl-6 text-sm">
          <span className="text-quiet tabular-nums">
            Source {index + 1} of {citations.length}
          </span>
          <span className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous source"
              disabled={index === 0}
              onClick={() => onMove(index - 1)}
            >
              <ChevronLeft strokeWidth={1.5} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next source"
              disabled={index === citations.length - 1}
              onClick={() => onMove(index + 1)}
            >
              <ChevronRight strokeWidth={1.5} />
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}

function Around({ text, className = "mb-6" }: { text: string; className?: string }) {
  return <p className={`${className} text-base whitespace-pre-line text-quiet`}>{text}</p>;
}
