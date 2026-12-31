"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { citationPlace, SHOWN_SOURCES } from "@/lib/citations";
import type { Citation } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { OpenCitation } from "./message";

type Props = { citations: Citation[]; openChunk: string | null; onOpen: OpenCitation };

/** The sources under an answer. Of a long list only the first few, and the rest in a box. */
export function Sources({ citations, openChunk, onOpen }: Props) {
  const t = useTranslations("chat.source");
  // For one more, a button would take as much room as the source itself.
  const long = citations.length > SHOWN_SOURCES + 1;
  return (
    <>
      <ul className="stagger mt-4 grid gap-1" aria-label={t("list")}>
        {citations.map((citation, index) => (
          // On paper all of them are needed, because the numbers in the text point to them.
          <li
            key={citation.id}
            className={cn(long && index >= SHOWN_SOURCES && "hidden print:list-item")}
          >
            <Source
              citation={citation}
              named
              active={citation.chunk_id === openChunk}
              onPress={(from) => onOpen(citations, citation.id, from)}
            />
          </li>
        ))}
      </ul>
      {long && <AllSources citations={citations} openChunk={openChunk} onOpen={onOpen} />}
    </>
  );
}

function AllSources({ citations, openChunk, onOpen }: Props) {
  const t = useTranslations("chat.source");
  const [shown, setShown] = useState(false);
  const files = [...new Set(citations.map((citation) => citation.document_id))].map((id) =>
    citations.filter((citation) => citation.document_id === id),
  );
  return (
    <Dialog open={shown} onOpenChange={setShown}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm" className="mt-3 print:hidden">
          {t("all", { count: citations.length })}
        </Button>
      </DialogTrigger>
      <DialogContent title={t("allTitle")} className="max-w-xl">
        {/* tabIndex: with the arrow keys it can be scrolled without stepping through every source. */}
        <div
          tabIndex={0}
          role="group"
          aria-label={t("allTitle")}
          className="mt-4 -mr-3 max-h-[60vh] overflow-y-auto pr-3"
        >
          {files.map((sources) => (
            <section key={sources[0].document_id} className="mb-5 last:mb-0">
              <h3 className="sticky top-0 bg-canvas pb-2 text-sm font-medium break-words text-ink">
                {sources[0].document_name}
              </h3>
              <ul className="grid gap-0.5 pl-2">
                {sources.map((citation) => (
                  <li key={citation.id}>
                    <Source
                      citation={citation}
                      active={citation.chunk_id === openChunk}
                      onPress={(from) => {
                        onOpen(citations, citation.id, from);
                        setShown(false);
                      }}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Source({
  citation,
  named = false,
  active,
  onPress,
}: {
  citation: Citation;
  /** With the name of the file, where no heading says it. */
  named?: boolean;
  active: boolean;
  onPress: (from: HTMLElement) => void;
}) {
  const t = useTranslations("chat.source");
  return (
    <button
      type="button"
      data-chunk={citation.chunk_id}
      onClick={(event) => onPress(event.currentTarget)}
      className={cn(
        "-ml-2 flex max-w-full items-baseline gap-2.5 rounded-sm px-2 py-1 text-left text-sm transition-colors duration-150 hover:bg-ink/5",
        active && "bg-ink/5",
      )}
    >
      <span className={cn("text-quiet tabular-nums", !named && "min-w-5 text-right")}>
        {citation.number}
      </span>
      <span className="min-w-0">
        {named && (
          <>
            <span className="font-medium break-words text-ink">{citation.document_name}</span>{" "}
          </>
        )}
        <span className={named ? "text-quiet" : "text-ink"}>{citationPlace(t, citation)}</span>
      </span>
    </button>
  );
}
