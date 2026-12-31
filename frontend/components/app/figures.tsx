"use client";

import { Download, FileText, Workflow } from "lucide-react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/misc";
import { kindOf } from "@/lib/files";
import type { Citation, FileDetail, FileFigure, Figure } from "@/lib/types";
import { cn } from "@/lib/utils";
import { MermaidSource } from "./mermaid-source";
import type { OpenCitation } from "./message";

/** What backend/app/rag/search.py puts before the words of an AI about a picture. */
const SHOWS = "What the picture shows: ";

/** The words of a file about a picture, and what an AI sees in it. Only the first are a quote. */
export function pictureWords(content: string): { said: string; seen: string } {
  const [said, ...seen] = content.split(SHOWS);
  return { said: said.trim(), seen: seen.join(" ").trim() };
}

const SHOWN_IN_ANSWER = 4;

/** A picture from a file, or a line that says that it is gone. It is on white, also in the dark. */
export function FigureImage({
  documentId,
  figure,
  name,
  className,
  onGone,
}: {
  documentId: string;
  figure: Figure;
  name: string;
  className?: string;
  onGone?: () => void;
}) {
  const t = useTranslations("inside");
  const [gone, setGone] = useState(false);
  if (figure.mermaid) return <MermaidSource source={figure.mermaid} />;
  if (gone) return <p className="p-4 text-sm text-quiet">{t("gone")}</p>;
  return (
    <Image
      unoptimized
      src={`/api/v1/documents/${documentId}/figures/${figure.id}`}
      width={figure.width ?? 1}
      height={figure.height ?? 1}
      alt={name}
      className={cn("bg-white", className)}
      onError={() => {
        setGone(true);
        onGone?.();
      }}
    />
  );
}

/** Small, for a grid or a row. A diagram that is text has no picture to make small. */
function Small({
  documentId,
  figure,
  name,
  className,
  onOpen,
  onGone,
}: {
  documentId: string;
  figure: Figure;
  name: string;
  className?: string;
  onOpen: () => void;
  onGone?: () => void;
}) {
  const t = useTranslations("inside");
  return (
    <button
      type="button"
      aria-label={t("larger", { name })}
      onClick={onOpen}
      className={cn(
        "group grid place-items-center overflow-hidden rounded-md border border-hairline bg-white transition-colors duration-150 hover:border-border-strong",
        figure.mermaid && "bg-surface-soft",
        className,
      )}
    >
      {figure.mermaid ? (
        <Workflow className="size-8 text-quiet" strokeWidth={1.25} aria-hidden />
      ) : (
        <FigureImage
          documentId={documentId}
          figure={figure}
          name=""
          className="size-full object-contain p-1.5"
          onGone={onGone}
        />
      )}
    </button>
  );
}

function Large({
  documentId,
  figure,
  name,
  seen,
  onClose,
  children,
}: {
  documentId: string;
  figure: Figure | null;
  name: string;
  /** What an AI wrote about it. */
  seen?: string | null;
  onClose: () => void;
  children?: React.ReactNode;
}) {
  const t = useTranslations("inside");
  return (
    <Dialog open={figure !== null} onOpenChange={(open) => !open && onClose()}>
      {figure && (
        <DialogContent title={name} className="top-[5vh] max-h-[90vh] max-w-4xl">
          <div className="mt-5">
            <FigureImage
              key={figure.id}
              documentId={documentId}
              figure={figure}
              name={name}
              className="mx-auto h-auto max-h-[64vh] w-auto max-w-full rounded-md border border-hairline object-contain"
            />
          </div>
          {seen && <Seen text={seen} />}
          <div className="mt-5 flex flex-wrap gap-2">
            {children}
            {!figure.mermaid && (
              <Button asChild variant="secondary">
                <a
                  href={`/api/v1/documents/${documentId}/figures/${figure.id}`}
                  download={`${name.slice(0, 80)}.webp`}
                >
                  <Download strokeWidth={1.5} />
                  {t("download")}
                </a>
              </Button>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}

/** In the type of the app and with its own title, because these words are not from the file. */
export function Seen({ text, className }: { text: string; className?: string }) {
  const t = useTranslations("inside");
  return (
    <div className={cn("mt-5 font-sans text-base", className)}>
      <p className="text-sm text-quiet">{t("seen")}</p>
      <p className="mt-1 leading-relaxed break-words">{text}</p>
    </div>
  );
}

/** Under an answer: the pictures it rests on, small. One opens large, and from there its source. */
export function AnswerFigures({
  citations,
  onOpen,
}: {
  citations: Citation[];
  onOpen: OpenCitation;
}) {
  const t = useTranslations("inside");
  const [open, setOpen] = useState<Citation | null>(null);
  const [gone, setGone] = useState<string[]>([]);
  const shown = citations
    .filter(({ figure }) => figure && !gone.includes(figure.id))
    .filter((one, i, all) => all.findIndex((other) => other.figure!.id === one.figure!.id) === i)
    .slice(0, SHOWN_IN_ANSWER);
  if (!shown.length) return null;
  const nameOf = (citation: Citation) =>
    citation.figure!.caption ??
    t(citation.figure!.mermaid ? "diagram" : "picture", { number: citation.number });
  return (
    <>
      <ul className="stagger mt-4 flex flex-wrap gap-3" aria-label={t("inAnswer")}>
        {shown.map((citation) => (
          <li key={citation.figure!.id} className="w-40 max-w-full sm:w-48">
            <Small
              documentId={citation.document_id}
              figure={citation.figure!}
              name={nameOf(citation)}
              className="aspect-4/3 w-full"
              onOpen={() => setOpen(citation)}
              onGone={() => setGone([...gone, citation.figure!.id])}
            />
            <p className="mt-1.5 flex gap-2 text-sm">
              <span className="text-quiet tabular-nums">{citation.number}</span>
              <span className="line-clamp-2 min-w-0 break-words">{nameOf(citation)}</span>
            </p>
          </li>
        ))}
      </ul>
      <Large
        documentId={open?.document_id ?? ""}
        figure={open?.figure ?? null}
        name={open ? nameOf(open) : ""}
        onClose={() => setOpen(null)}
      >
        <Button
          onClick={(event) => {
            const from = event.currentTarget;
            onOpen(citations, open!.id, from);
            setOpen(null);
          }}
        >
          <FileText strokeWidth={1.5} />
          {t("source")}
        </Button>
      </Large>
    </>
  );
}

/** On the page of a file: everything that was found in it. */
export function FileFigures({ file }: { file: FileDetail }) {
  const t = useTranslations("inside");
  const files = useTranslations("files");
  const [open, setOpen] = useState<FileFigure | null>(null);
  if (!file.figures.length && !file.figures_waiting) return null;
  const nameOf = (figure: FileFigure) =>
    figure.caption ??
    t(figure.mermaid ? "diagram" : "picture", { number: file.figures.indexOf(figure) + 1 });
  const photo = kindOf(file.name) === "photo";
  return (
    <section className="mt-10">
      {!photo && (
        <>
          <h2 className="text-title-sm">{t("pictures")}</h2>
          {file.figures.length > 0 && <p className="mt-2 max-w-2xl">{t("picturesText")}</p>}
        </>
      )}
      {file.figures_waiting && (
        <p role="status" className="mt-3 flex items-center gap-2 text-sm text-quiet">
          <Spinner className="shrink-0" />
          {t("waiting")}
        </p>
      )}
      <ul className={cn("mt-5 grid gap-x-5 gap-y-6", !photo && "sm:grid-cols-2 lg:grid-cols-3")}>
        {file.figures.map((figure) => (
          <li key={figure.id} className={cn(photo && "max-w-xl")}>
            <Small
              documentId={file.id}
              figure={figure}
              name={photo ? file.name : nameOf(figure)}
              className={photo ? "w-full" : "aspect-4/3 w-full"}
              onOpen={() => setOpen(figure)}
            />
            {!photo && (
              <div className="mt-2 flex items-baseline justify-between gap-4 text-sm">
                <span className="line-clamp-2 min-w-0 break-words text-ink">{nameOf(figure)}</span>
                {figure.page !== null && (
                  <span className="shrink-0 text-quiet tabular-nums">
                    {files(kindOf(file.name) === "slides" ? "slide" : "page", {
                      page: figure.page,
                    })}
                  </span>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <Large
        documentId={file.id}
        figure={open}
        name={open ? (photo ? file.name : nameOf(open)) : ""}
        seen={open?.description}
        onClose={() => setOpen(null)}
      />
    </section>
  );
}
