"use client";

import { useEffect, useRef } from "react";
import { Skeleton } from "@/components/ui/misc";
import { markQuotes } from "@/lib/citations";
import { usePassage } from "@/lib/queries";
import type { Citation } from "@/lib/types";

/** The passage as it was read from the file, with a little of the text around it. */
export function PassageText({ citation }: { citation: Citation }) {
  const { data: passage, error } = usePassage(citation.document_id, citation.chunk_id);
  const mark = useRef<HTMLElement>(null);
  const pieces = passage ? markQuotes(passage.content, citation.quotes) : [];
  const first = pieces.findIndex((piece) => piece.marked);

  useEffect(() => {
    if (passage) mark.current?.scrollIntoView({ block: "center" });
  }, [passage, citation]);

  return (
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
          {first < 0 && (
            <p className="mb-6 font-sans text-sm text-body">
              The answer sums up this passage, so the whole passage is marked.
            </p>
          )}
          {passage.before && <Around text={`…${passage.before.slice(-280)}`} />}
          {passage.section && (
            <p className="mb-3 text-xl font-medium text-ink">
              {passage.section.split(" > ").at(-1)}
            </p>
          )}
          {first < 0 ? (
            <p className="page-passage -mx-3 py-1 pr-3 pl-2 break-words whitespace-pre-line text-ink">
              {passage.content}
            </p>
          ) : (
            <p className="break-words whitespace-pre-line text-ink">
              {pieces.map((piece, i) =>
                piece.marked ? (
                  <mark
                    key={i}
                    ref={i === first ? mark : undefined}
                    className="highlight highlight-draw"
                  >
                    {piece.text}
                  </mark>
                ) : (
                  piece.text
                ),
              )}
            </p>
          )}
          {passage.after && <Around text={`${passage.after.slice(0, 280)}…`} className="mt-6" />}
        </div>
      )}
    </div>
  );
}

function Around({ text, className = "mb-6" }: { text: string; className?: string }) {
  return <p className={`${className} text-base whitespace-pre-line text-quiet`}>{text}</p>;
}
