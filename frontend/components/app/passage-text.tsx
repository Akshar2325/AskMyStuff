"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { Skeleton } from "@/components/ui/misc";
import { markQuotes } from "@/lib/citations";
import { usePassage } from "@/lib/queries";
import { cn } from "@/lib/utils";
import type { Citation } from "@/lib/types";
import { FigureImage, pictureWords, Seen } from "./figures";
import { PassageRows } from "./passage-table";

/** The passage as it was read from the file, with a little of the text around it. */
export function PassageText({ citation }: { citation: Citation }) {
  const t = useTranslations("chat.source");
  const { data: passage, error } = usePassage(citation.document_id, citation.chunk_id);
  const mark = useRef<HTMLElement>(null);
  const table = !!passage?.table;
  const words = passage?.figure ? pictureWords(passage.content) : null;
  // A diagram that is text is shown as one, so it is not written out again below.
  const content =
    words?.said.replace(passage?.figure?.mermaid ?? "", "").trim() ?? passage?.content;
  const pieces = content ? markQuotes(content, citation.quotes) : [];
  const first = pieces.findIndex((piece) => piece.marked);

  useEffect(() => {
    if (passage && !passage.figure) mark.current?.scrollIntoView({ block: "center" });
  }, [passage, citation]);

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={t("passage")}
      className={cn(
        "min-h-0 flex-1 overflow-y-auto font-file text-[17px] leading-[1.65]",
        table ? "py-6" : "px-6 py-8",
      )}
    >
      {error && <p className="font-sans text-base">{t("gone")}</p>}
      {!passage && !error && (
        <div className="grid gap-3">
          <Skeleton className="h-4" />
          <Skeleton className="h-4" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      )}
      {passage && table && <PassageRows passage={passage} citation={citation} />}
      {passage && !table && (
        <div key={passage.chunk_id}>
          {passage.figure && (
            <FigureImage
              documentId={passage.document_id}
              figure={passage.figure}
              name={passage.figure.caption ?? t("passage")}
              className="mb-6 h-auto max-h-[60vh] w-auto max-w-full rounded-md border border-hairline object-contain"
            />
          )}
          {first < 0 && !passage.figure && (
            <p className="mb-6 font-sans text-sm text-body">{t("whole")}</p>
          )}
          {passage.before && <Around text={`…${passage.before.slice(-280)}`} />}
          {passage.section && (
            <p className="mb-3 text-xl font-medium text-ink">
              {passage.section.split(" > ").at(-1)}
            </p>
          )}
          {!content ? null : first < 0 ? (
            <p className="page-passage -mx-3 py-1 pr-3 pl-2 break-words whitespace-pre-line text-ink">
              {content}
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
          {words?.seen && <Seen text={words.seen} className="mt-6" />}
        </div>
      )}
    </div>
  );
}

function Around({ text, className = "mb-6" }: { text: string; className?: string }) {
  return <p className={`${className} text-base whitespace-pre-line text-quiet`}>{text}</p>;
}
