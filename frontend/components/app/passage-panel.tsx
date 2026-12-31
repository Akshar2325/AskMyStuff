"use client";

import { ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { Tabs } from "radix-ui";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Link } from "@/i18n/navigation";
import { citationPlace } from "@/lib/citations";
import { originalFile } from "@/lib/files";
import { useOriginal, usePassage } from "@/lib/queries";
import type { Citation } from "@/lib/types";
import { useMedia } from "@/lib/use-media";
import { PassageText } from "./passage-text";

/** Only here, so that no other page carries the PDF reader. */
const PdfPage = dynamic(() => import("./pdf-page"), { ssr: false });

export type OpenPassage = { citations: Citation[]; index: number };

type Props = {
  open: OpenPassage;
  onMove: (index: number) => void;
  onClose: () => void;
};

/** The cited passage in its file: a side panel on wide screens, a drawer on small ones. */
export function PassagePanel(props: Props) {
  const t = useTranslations("chat.source");
  const wide = useMedia("(min-width: 1100px)");
  if (wide) {
    return (
      <aside
        aria-label={t("title")}
        className="w-[clamp(420px,40vw,640px)] shrink-0 animate-[panel-in_220ms_var(--ease-out)] border-l border-hairline"
      >
        <Content {...props} />
      </aside>
    );
  }
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && props.onClose()}>
      <DialogContent title={t("title")} side="right" className="w-full max-w-[560px]">
        <Content {...props} />
      </DialogContent>
    </Dialog>
  );
}

function Content({ open: { citations, index }, onMove, onClose }: Props) {
  const t = useTranslations("chat.source");
  const files = useTranslations("files");
  const pdf = useTranslations("pdf");
  const citation = citations[index];
  const [view, setView] = useState("page");
  const textTab = useRef<HTMLButtonElement>(null);
  const paged = citation.page_start !== null;
  const [share, setShare] = useState<number | null>(0);
  const file = useOriginal(paged ? citation.document_id : null, setShare);
  const { error } = usePassage(citation.document_id, citation.chunk_id);
  const original = originalFile(
    files,
    { id: citation.document_id, name: citation.document_name },
    citation.page_start,
  );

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
          <p className="mt-0.5 text-sm text-quiet">{citationPlace(t, citation)}</p>
          {(paged ? file.error?.status !== 404 : !error) && (
            <a
              href={original.href}
              target="_blank"
              className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-ink underline underline-offset-4"
            >
              {original.label}
              <ExternalLink className="size-3.5" strokeWidth={1.5} aria-hidden />
            </a>
          )}
        </div>
        <Button variant="ghost" size="icon" aria-label={t("close")} onClick={onClose}>
          <X strokeWidth={1.5} />
        </Button>
      </div>
      {paged ? (
        <Tabs.Root
          value={view}
          onValueChange={setView}
          className="relative flex min-h-0 flex-1 flex-col"
        >
          <Tabs.List
            aria-label={pdf("view")}
            className="flex h-12 shrink-0 items-stretch gap-5 border-b border-hairline pl-6 text-sm"
          >
            <Tab value="page">{pdf("page")}</Tab>
            <Tab value="text" ref={textTab}>
              {pdf("text")}
            </Tab>
          </Tabs.List>
          <Tabs.Content value="page" tabIndex={-1} className={tabPanel}>
            <PdfPage
              key={citation.document_id}
              citation={citation}
              file={file}
              share={share}
              onShowText={() => {
                setView("text");
                textTab.current?.focus(); // the button that was pressed is gone
              }}
            />
          </Tabs.Content>
          <Tabs.Content value="text" tabIndex={-1} className={tabPanel}>
            <PassageText citation={citation} />
          </Tabs.Content>
        </Tabs.Root>
      ) : (
        <PassageText citation={citation} />
      )}
      {citations.length > 1 && (
        <div className="flex items-center justify-between border-t border-hairline p-3 pl-6 text-sm">
          <span className="text-quiet tabular-nums">
            {t("position", { number: index + 1, total: citations.length })}
          </span>
          <span className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("previous")}
              disabled={index === 0}
              onClick={() => onMove(index - 1)}
            >
              <ChevronLeft strokeWidth={1.5} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("next")}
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

/** The page or the text inside scrolls and takes the focus, not the panel around it. */
const tabPanel = "flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden";

function Tab(props: React.ComponentProps<typeof Tabs.Trigger>) {
  return (
    <Tabs.Trigger
      className="-mb-px border-b-2 border-transparent text-quiet hover:text-ink data-[state=active]:border-ink data-[state=active]:font-medium data-[state=active]:text-ink"
      {...props}
    />
  );
}
