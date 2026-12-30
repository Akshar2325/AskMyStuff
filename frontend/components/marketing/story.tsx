"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { STEPS, STEPS_TITLE, SUMMARY, TAGLINE } from "@/lib/content";
import { useTheme } from "@/lib/theme";
import { useMedia } from "@/lib/use-media";
import { cn } from "@/lib/utils";
import { PaperSheet } from "./paper-sheet";
import { PILE } from "./pile-content";

const PaperScene = dynamic(() => import("./paper-scene"), { ssr: false });

/** The chapter with the question box. */
const QUESTIONS_AT = 1;
/** The panel colour for each chapter. */
const BACKDROPS = ["bg-mint", "bg-cream", "bg-peach", "bg-mustard", "bg-mint"];

function canShow3d() {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (connection?.saveData) return false;
  try {
    return Boolean(document.createElement("canvas").getContext("webgl2"));
  } catch {
    return false;
  }
}

/**
 * The top of the landing page. The text scrolls past while the panel stays, and the same sheets
 * of paper change shape with every chapter: pile, book, planes, spiral, ring.
 */
export function Story() {
  const [active, setActive] = useState(0);
  const [chapter, setChapter] = useState(0);
  const [load3d, setLoad3d] = useState(false);
  const [ready, setReady] = useState(false);
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const theme = useTheme();
  const root = useRef<HTMLDivElement>(null);
  const position = useRef(0);
  const scrolledTo = useRef(0);

  useEffect(() => {
    const chapters = [...root.current!.querySelectorAll<HTMLElement>("[data-chapter-text]")];
    const measure = () => {
      const height = window.innerHeight;
      // On phones the panel covers the top half, so the reading line is lower.
      const line = height * (window.innerWidth >= 1024 ? 0.53 : 0.76);
      // Each chapter is a point, or a stretch if it is taller than the screen.
      const spans = chapters.map((element) => {
        const box = element.getBoundingClientRect();
        const middle = box.top + box.height / 2;
        const reach = Math.max(0, (box.height - height) / 2);
        return { from: middle - reach, to: middle + reach };
      });
      const next = spans.findIndex((span) => span.to > line);
      let value = spans.length - 1;
      if (next === 0) value = 0;
      else if (next > 0) {
        const { from, to } = spans[next];
        const before = spans[next - 1].to;
        value = line >= from ? next : next - 1 + (line - before) / (from - before);
        // Scrolling through the question chapter turns to the next page, one after the other.
        if (next === QUESTIONS_AT && line >= from && to > from) {
          const page = Math.min(
            PILE.length - 1,
            Math.floor(((line - from) / (to - from)) * PILE.length),
          );
          if (page !== scrolledTo.current) setActive(page);
          scrolledTo.current = page;
        }
      }
      // Whatever the screen height, the page starts with the pile.
      position.current = value * Math.min(1, window.scrollY / 200);
      setChapter(Math.round(position.current));
    };
    measure();
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, []);
  const progress = useCallback(() => position.current, []);

  // The text and buttons come first. The 3D loads once the browser has nothing else to do.
  useEffect(() => {
    if (!canShow3d()) return;
    if (!("requestIdleCallback" in window)) {
      const timer = setTimeout(() => setLoad3d(true), 600);
      return () => clearTimeout(timer);
    }
    const id = requestIdleCallback(() => setLoad3d(true), { timeout: 2000 });
    return () => cancelIdleCallback(id);
  }, []);

  const turn = (by: number) => setActive((page) => (page + by + PILE.length) % PILE.length);
  // Drag or swipe sideways over the paper to turn a page.
  const dragStart = useRef<number | null>(null);
  const readable = chapter !== 2 && chapter !== 3;

  const chapterClass =
    "flex min-h-[62svh] flex-col justify-center lg:col-start-1 lg:min-h-[92vh] lg:max-w-lg";

  return (
    <div
      ref={root}
      className="mx-auto max-w-7xl px-5 sm:px-8 lg:grid lg:grid-cols-[minmax(0,11fr)_minmax(0,12fr)] lg:gap-x-12"
    >
      <section
        data-chapter-text
        className="intro-rise flex flex-col justify-center py-12 lg:col-start-1 lg:min-h-[calc(100dvh-64px)] lg:py-6"
      >
        <h1 className="text-hero">{TAGLINE}</h1>
        <p className="mt-6 max-w-[34rem] text-lg leading-relaxed">{SUMMARY}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link href="/sign-up">Upload your first file</Link>
          </Button>
          <Button asChild size="lg" variant="secondary">
            <a href="#how-it-works">See how it works</a>
          </Button>
        </div>
      </section>

      <div className="sticky top-16 z-10 -mx-5 h-[46svh] bg-canvas px-5 pb-3 sm:-mx-8 sm:px-8 lg:col-start-2 lg:row-span-5 lg:row-start-1 lg:mx-0 lg:h-[calc(100dvh-64px)] lg:self-start lg:px-0 lg:pt-2 lg:pb-6">
        <div
          data-testid="paper-panel"
          data-chapter={chapter}
          data-ready={ready}
          onPointerDown={(event) => {
            dragStart.current = event.clientX;
          }}
          onPointerUp={(event) => {
            const moved = event.clientX - (dragStart.current ?? event.clientX);
            dragStart.current = null;
            if (readable && Math.abs(moved) > 40) turn(moved < 0 ? 1 : -1);
          }}
          className={cn(
            "relative h-full touch-pan-y overflow-hidden rounded-lg transition-colors duration-700 select-none",
            readable && "cursor-grab active:cursor-grabbing",
            BACKDROPS[chapter],
            "intro-rise",
          )}
        >
          <div
            className={cn(
              "absolute inset-0 grid place-items-center p-6 transition-opacity duration-300 sm:p-12",
              ready && "invisible opacity-0",
            )}
          >
            <PaperSheet page={PILE[active]} />
          </div>
          {load3d && (
            <div className="absolute inset-0">
              <PaperScene
                active={active}
                dark={theme === "dark"}
                still={still}
                progress={progress}
                onReady={() => setReady(true)}
              />
            </div>
          )}
          <div
            className={cn(
              "absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center rounded-lg bg-canvas p-1 text-sm text-ink shadow-md transition-[opacity,visibility] duration-300 lg:bottom-5",
              !readable && "invisible opacity-0",
            )}
          >
            <Button variant="ghost" size="icon" aria-label="Previous page" onClick={() => turn(-1)}>
              <ChevronLeft strokeWidth={1.5} />
            </Button>
            <span className="min-w-24 text-center tabular-nums" aria-live="polite">
              Page {active + 1} of {PILE.length}
            </span>
            <Button variant="ghost" size="icon" aria-label="Next page" onClick={() => turn(1)}>
              <ChevronRight strokeWidth={1.5} />
            </Button>
          </div>
        </div>
      </div>

      <section
        data-chapter-text
        className="flex min-h-[62svh] flex-col justify-center lg:col-start-1 lg:block lg:h-[280vh] lg:max-w-lg"
      >
        <div className="lg:sticky lg:top-16 lg:flex lg:h-[calc(100dvh-64px)] lg:flex-col lg:justify-center">
          <h2 data-fx="title" className="text-display-xl">
            Ask, and it opens at the right page
          </h2>
          <Picker active={active} onPick={setActive} />
        </div>
      </section>

      {STEPS.map((step, index) => (
        <section
          key={step.title}
          data-chapter-text
          id={index === 0 ? "how-it-works" : undefined}
          className={chapterClass}
        >
          {index === 0 && (
            <h2 data-fx="title" className="mb-12 text-display-xl lg:mb-20">
              {STEPS_TITLE}
            </h2>
          )}
          <h3 className="flex items-baseline gap-4 text-display-lg">
            <span data-fx="count" className="text-quiet tabular-nums">
              {index + 1}
            </span>
            <span data-fx="title">{step.title}</span>
          </h3>
          <p data-fx="words" className="mt-5 text-lg leading-relaxed text-ink">
            {step.text}
          </p>
        </section>
      ))}
    </div>
  );
}

function Picker({ active, onPick }: { active: number; onPick: (index: number) => void }) {
  const page = PILE[active];
  return (
    <div className="mt-6 overflow-hidden rounded-lg border border-hairline lg:mt-10">
      <div role="group" aria-label="Try a question" className="flex flex-col p-2">
        {PILE.map((item, index) => (
          <button
            key={item.question}
            type="button"
            aria-pressed={index === active}
            onClick={() => onPick(index)}
            className={cn(
              "rounded-sm px-4 py-2.5 text-left text-base transition-[background-color,color,padding] duration-300",
              index === active
                ? "bg-primary pl-6 font-medium text-on-primary"
                : "text-ink hover:bg-surface-strong/50",
            )}
          >
            {item.question}
          </button>
        ))}
      </div>
      <div className="border-t border-hairline p-6 lg:min-h-40" aria-live="polite">
        <p key={page.question} className="enter text-title-sm text-ink">
          <span className="highlight highlight-draw [--draw-delay:900ms]">{page.answer}</span>{" "}
          <span className="chip-in inline-grid h-5 min-w-5 place-items-center rounded-xs bg-yellow px-1 align-[1px] text-xs font-medium text-on-yellow">
            1
          </span>
        </p>
        <p className="mt-2 text-sm text-quiet">
          {page.file}, {page.place.charAt(0).toLowerCase() + page.place.slice(1)}
        </p>
      </div>
    </div>
  );
}
