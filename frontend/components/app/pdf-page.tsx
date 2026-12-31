"use client";

import { ChevronLeft, ChevronRight, Minus, MoveHorizontal, Plus } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/misc";
import { useErrorText } from "@/lib/api-text";
import { drawPage, isDark, measureIn, openPdf, readPage } from "@/lib/pdf";
import {
  findEvidence,
  marksOn,
  nextMarked,
  pagesOf,
  readLetters,
  type Found,
  type Letters,
  type Mark,
  type PageText,
} from "@/lib/pdf-marks";
import { usePassage, type useOriginal } from "@/lib/queries";
import type { Citation, Passage } from "@/lib/types";
import { useMedia } from "@/lib/use-media";
import { cn } from "@/lib/utils";

/** How wide a page is drawn, compared to the panel. */
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

/** The real page of a PDF with the cited line marked. */
export default function PdfPage({
  citation,
  file,
  share,
  onShowText,
}: {
  citation: Citation;
  file: ReturnType<typeof useOriginal>;
  /** How much of the file has arrived, from 0 to 1, or null if that is unknown. */
  share: number | null;
  onShowText: () => void;
}) {
  const t = useTranslations("pdf");
  const common = useTranslations("common");
  const errorText = useErrorText();
  const passage = usePassage(citation.document_id, citation.chunk_id);
  const { pdf, broken } = usePdf(file.data);

  if (file.error?.status === 404) {
    return <Problem text={t("deleted")} quotes={citation.quotes} />;
  }
  if (file.error) {
    return (
      <Problem text={errorText(file.error)}>
        <Button size="sm" onClick={() => file.refetch()}>
          {common("tryAgain")}
        </Button>
      </Problem>
    );
  }
  if (broken) {
    return (
      <Problem text={t("fileNotDrawn")}>
        <Button size="sm" onClick={onShowText}>
          {t("showText")}
        </Button>
      </Problem>
    );
  }
  if (!pdf || passage.isPending) return <Loading share={file.isPending ? share : null} />;
  return (
    <Pages
      key={citation.chunk_id}
      pdf={pdf}
      citation={citation}
      passage={passage.data ?? null}
      onShowText={onShowText}
    />
  );
}

function usePdf(bytes: Uint8Array | undefined) {
  const [state, setState] = useState<{ pdf?: PDFDocumentProxy; broken?: boolean }>({});
  useEffect(() => {
    if (!bytes) return;
    let live = true;
    const opening = openPdf(bytes);
    opening
      .then((task) => task.promise)
      .then((pdf) => live && setState({ pdf }))
      .catch(() => live && setState({ broken: true }));
    return () => {
      live = false;
      opening.then((task) => task.destroy()).catch(() => {});
    };
  }, [bytes]);
  return state;
}

type Evidence = Found & { letters: Letters; texts: PageText[]; pages: number[] };

/** Looks for the line on the pages that the passage is on. Null while it looks. */
function useEvidence(pdf: PDFDocumentProxy, citation: Citation, passage: Passage | null) {
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  useEffect(() => {
    let live = true;
    const texts: PageText[] = [];
    const look = async () => {
      const last = Math.min(citation.page_end ?? citation.page_start!, pdf.numPages);
      for (let page = citation.page_start!; page <= last; page++)
        texts.push(await readPage(pdf, page));
    };
    look()
      .catch(() => {}) // a page without readable text can still be drawn
      .then(() => {
        if (!live) return;
        const letters = readLetters(texts);
        const found = findEvidence(letters, citation.quotes, passage?.content ?? null);
        setEvidence({ ...found, letters, texts, pages: pagesOf(letters, texts, found.spans) });
      });
    return () => {
      live = false;
    };
  }, [pdf, citation, passage]);
  return evidence;
}

function Pages({
  pdf,
  citation,
  passage,
  onShowText,
}: {
  pdf: PDFDocumentProxy;
  citation: Citation;
  passage: Passage | null;
  onShowText: () => void;
}) {
  const t = useTranslations("pdf");
  const evidence = useEvidence(pdf, citation, passage);
  const [turned, setTurned] = useState<number | null>(null);
  const small = useMedia("(max-width: 480px)");
  const [chosen, setZoom] = useState<number | null>(null);
  const [failed, setFailed] = useState<number | null>(null);
  if (!evidence) return <Loading share={null} />;

  const page = turned ?? evidence.pages[0] ?? Math.min(citation.page_start!, pdf.numPages);
  const zoom = chosen ?? (small ? closeUp(evidence) : 1);
  const elsewhere = nextMarked(evidence.pages, page);
  const step = ZOOMS.indexOf(zoom);
  return (
    <>
      <div
        className="absolute top-0 right-3 flex h-12 items-center"
        role="group"
        aria-label={t("page")}
      >
        <Control label={t("previous")} disabled={page <= 1} onClick={() => setTurned(page - 1)}>
          <ChevronLeft strokeWidth={1.5} />
        </Control>
        <span aria-live="polite" className="min-w-12 text-center text-sm text-quiet tabular-nums">
          <span className="sr-only">{t("position", { page, total: pdf.numPages })}</span>
          <span aria-hidden>
            {page} / {pdf.numPages}
          </span>
        </span>
        <Control
          label={t("next")}
          disabled={page >= pdf.numPages}
          onClick={() => setTurned(page + 1)}
        >
          <ChevronRight strokeWidth={1.5} />
        </Control>
        <span aria-hidden className="mx-1.5 h-5 w-px bg-hairline" />
        <Control
          label={t("zoomOut")}
          disabled={step === 0}
          onClick={() => setZoom(ZOOMS[step - 1])}
        >
          <Minus strokeWidth={1.5} />
        </Control>
        <Control
          label={t("zoomIn")}
          disabled={step === ZOOMS.length - 1}
          onClick={() => setZoom(ZOOMS[step + 1])}
        >
          <Plus strokeWidth={1.5} />
        </Control>
        <Control label={t("fit")} disabled={zoom === 1} onClick={() => setZoom(1)}>
          <MoveHorizontal strokeWidth={1.5} />
        </Control>
      </div>
      <Note
        evidence={evidence}
        quoted={citation.quotes.length > 0}
        page={page}
        gone={!passage}
        onShowText={onShowText}
        elsewhere={elsewhere}
        onTurn={setTurned}
      />
      {failed === page ? (
        <Problem text={t("pageNotDrawn")}>
          <Button size="sm" onClick={onShowText}>
            {t("showText")}
          </Button>
        </Problem>
      ) : (
        <Sheet
          pdf={pdf}
          page={page}
          zoom={zoom}
          evidence={evidence}
          name={citation.document_name}
          marked={evidence.kind === "line" ? citation.quotes.join(" ") : passage?.content}
          onFail={() => setFailed(page)}
        />
      )}
    </>
  );
}

/** A whole page is hard to read on a phone. This leaves out its margins, but none of the marked text. */
function closeUp({ texts, letters, ...found }: Evidence): number {
  if (!found.pages.length) return 1;
  const widths = texts.map((text, index) => {
    const marks = marksOn(text, index, letters, found);
    const left = Math.min(...marks.map((mark) => mark.left));
    return Math.max(...marks.map((mark) => mark.left + mark.width)) - left;
  });
  return ZOOMS.findLast((zoom) => zoom <= 1.5 && Math.max(...widths) * zoom <= 100) ?? 1;
}

/** Says what is marked if it is not simply the line, and why nothing is. */
function Note({
  evidence: { kind, texts, pages },
  quoted,
  page,
  gone,
  elsewhere,
  onShowText,
  onTurn,
}: {
  evidence: Evidence;
  quoted: boolean;
  page: number;
  gone: boolean;
  elsewhere: number | undefined;
  onShowText: () => void;
  onTurn: (page: number) => void;
}) {
  const t = useTranslations("pdf");
  const source = useTranslations("chat.source");
  const scanned = texts.some(({ runs }) => !runs.some(({ str }) => str.trim()));
  let text: string | null = null;
  if (kind === "passage") text = quoted ? t("noExactLine") : source("whole");
  if (kind === "none") {
    if (scanned) text = t("scan");
    else if (gone) text = t("processedAgain");
    else text = t("noLine");
  }
  const away = !pages.includes(page) && pages.length > 0;
  if (!text && elsewhere === undefined) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-hairline px-6 py-2.5 text-sm">
      {text && (
        <p role="status" className="min-w-48 flex-1 text-body">
          {text}
        </p>
      )}
      {kind === "none" && !gone && (
        <button type="button" onClick={onShowText} className={link}>
          {t("showText")}
        </button>
      )}
      {elsewhere !== undefined && (
        <button type="button" onClick={() => onTurn(elsewhere)} className={link}>
          {t(away ? "back" : "also", { page: elsewhere })}
        </button>
      )}
    </div>
  );
}
const link = "font-medium text-ink underline underline-offset-4";

function copy(from: HTMLCanvasElement, to: HTMLCanvasElement) {
  to.width = from.width;
  to.height = from.height;
  to.getContext("2d")!.drawImage(from, 0, 0);
}

type Picture = { page: number; ratio: number; marks: Mark[]; dark: boolean };

/** One page, drawn as wide as the panel times the zoom. */
function Sheet({
  pdf,
  page,
  zoom,
  evidence,
  name,
  marked,
  onFail,
}: {
  pdf: PDFDocumentProxy;
  page: number;
  zoom: number;
  evidence: Evidence;
  name: string;
  /** The marked words, for people who cannot see the picture. */
  marked: string | undefined;
  onFail: () => void;
}) {
  const t = useTranslations("pdf");
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [room, setRoom] = useState(0);
  const [picture, setPicture] = useState<Picture | null>(null);
  const width = room * zoom;

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setRoom(Math.floor(entry.contentRect.width)));
    observer.observe(scroller.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!width) return;
    let live = true;
    const drawing = drawPage(pdf, page, width);
    drawing.picture
      .then((drawn) => {
        if (!drawn) return;
        if (live) copy(drawn.canvas, canvas.current!);
        drawn.canvas.width = 0;
        if (!live) return;
        const { sheet } = drawn;
        const index = evidence.texts.findIndex((text) => text.page === page);
        const text = evidence.texts[index];
        const marks = text
          ? marksOn(text, index, evidence.letters, evidence, measureIn(text.styles))
          : [];
        const dark = marks.length > 0 && isDark(canvas.current!, marks[0]);
        setPicture({ page, ratio: sheet.width / sheet.height, marks, dark });
      })
      .catch(() => live && onFail());
    return () => {
      live = false;
      drawing.cancel();
    };
    // `onFail` only sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdf, page, width, evidence]);

  // Bring the line into view when its page appears, but leave the reader alone after a zoom.
  const shown = picture?.page;
  useEffect(() => {
    const area = scroller.current!;
    const marks = [...area.querySelectorAll("[data-mark]")].map((m) => m.getBoundingClientRect());
    if (!marks.length) {
      area.scrollTo(0, 0); // not returned: new browsers give a promise, and React would call it
      return;
    }
    const view = area.getBoundingClientRect();
    // Up and down the first line counts. Sideways all of them do, or a long second line is cut off.
    const left = Math.min(...marks.map((mark) => mark.left));
    const right = Math.max(...marks.map((mark) => mark.right));
    area.scrollBy({
      left: (left + right) / 2 - (view.left + view.width / 2),
      top: (marks[0].top + marks[0].bottom) / 2 - (view.top + view.height / 2),
      behavior: "instant",
    });
  }, [shown]);

  // Zoom in on what is in the middle.
  const before = useRef(zoom);
  useLayoutEffect(() => {
    const area = scroller.current!;
    const by = zoom / before.current;
    before.current = zoom;
    if (by === 1) return;
    const middle = { x: area.clientWidth / 2, y: area.clientHeight / 2 };
    area.scrollTo({
      left: (area.scrollLeft + middle.x) * by - middle.x,
      top: (area.scrollTop + middle.y) * by - middle.y,
      behavior: "instant",
    });
  }, [zoom]);

  const { kind } = evidence;
  return (
    <div
      ref={scroller}
      tabIndex={0}
      role="region"
      aria-label={t("region", { page, name })}
      aria-busy={shown !== page}
      className="min-h-0 flex-1 overflow-auto bg-surface-strong/50 p-3 [scrollbar-gutter:stable_both-edges]"
    >
      {picture !== null && picture.marks.length > 0 && (
        <p className="sr-only">
          {t.rich("marked", { page: picture.page, mark: () => <mark>{marked}</mark> })}
        </p>
      )}
      <div
        data-theme="light"
        // With reduced motion every change of size is a very short transition, and then the new width
        // would not be there yet when the zoom above scrolls.
        className="relative isolate mx-auto bg-white shadow-md transition-none"
        style={{ width: width || "100%", aspectRatio: picture?.ratio ?? 1 / Math.SQRT2 }}
      >
        <canvas ref={canvas} aria-hidden className="block size-full" />
        {picture?.marks.map(({ left, top, width, height, angle }, index) => (
          <div
            key={`${picture.page}-${index}`}
            aria-hidden
            data-mark={kind}
            className={cn(
              "absolute origin-top-left",
              picture.dark ? "opacity-45" : "mix-blend-multiply",
            )}
            style={{
              left: `${left}%`,
              top: `${top}%`,
              width: `${width}%`,
              height: `${height}%`,
              rotate: `${angle}deg`,
            }}
          >
            {kind === "line" ? (
              <span
                className="page-line highlight-draw absolute -inset-x-0.5 -inset-y-[18%]"
                style={{ "--draw-delay": `${150 + index * 180}ms` } as React.CSSProperties}
              />
            ) : (
              <span className="page-passage enter absolute -inset-x-2 -inset-y-1" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Control({ label, ...props }: { label: string } & React.ComponentProps<typeof Button>) {
  return (
    <Tip label={label}>
      <Button variant="ghost" size="icon" className="size-8" aria-label={label} {...props} />
    </Tip>
  );
}

function Loading({ share }: { share: number | null }) {
  const t = useTranslations("pdf");
  return (
    <div className="grid min-h-0 flex-1 content-start justify-items-center gap-5 overflow-hidden bg-surface-strong/50 p-4">
      <div
        data-theme="light"
        className="grid aspect-[1/1.414] w-full content-center justify-items-center gap-3 bg-white shadow-md"
      >
        <p role="status" className="text-sm text-quiet">
          {t("loading")}
        </p>
        {share !== null && (
          <progress
            aria-label={t("loaded")}
            value={share}
            className="h-1 w-40 appearance-none overflow-hidden rounded-full bg-hairline [&::-moz-progress-bar]:bg-ink [&::-webkit-progress-bar]:bg-hairline [&::-webkit-progress-value]:bg-ink"
          />
        )}
      </div>
    </div>
  );
}

function Problem({
  text,
  quotes = [],
  children,
}: {
  text: string;
  quotes?: string[];
  children?: React.ReactNode;
}) {
  const t = useTranslations("pdf");
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-8">
      <p role="alert" className="text-base text-ink">
        {text}
      </p>
      {quotes.length > 0 && (
        <>
          <p className="mt-6 text-sm text-quiet">{t("basedOn")}</p>
          <blockquote className="mt-2 font-file text-[17px] leading-[1.65] text-ink">
            <mark className="highlight">{quotes.join(" ")}</mark>
          </blockquote>
        </>
      )}
      {children && <div className="mt-5">{children}</div>}
    </div>
  );
}
