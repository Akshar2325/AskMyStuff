"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useMedia } from "@/lib/use-media";
import { cn } from "@/lib/utils";
import { PaperSheet } from "./paper-sheet";
import { PILE } from "./pile-content";

const PaperPile = dynamic(() => import("./paper-pile"), { ssr: false });

function hasWebGL() {
  try {
    return Boolean(document.createElement("canvas").getContext("webgl2"));
  } catch {
    return false;
  }
}

export function Hero() {
  const [active, setActive] = useState(0);
  const [load3d, setLoad3d] = useState(false);
  const [ready, setReady] = useState(false);
  const wide = useMedia("(min-width: 1024px)");
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const page = PILE[active];

  // The text and buttons come first. The 3D pile loads once the browser has nothing else to do.
  useEffect(() => {
    if (!wide || !hasWebGL()) return;
    if (!("requestIdleCallback" in window)) {
      const timer = setTimeout(() => setLoad3d(true), 600);
      return () => clearTimeout(timer);
    }
    const id = requestIdleCallback(() => setLoad3d(true), { timeout: 2000 });
    return () => cancelIdleCallback(id);
  }, [wide]);

  return (
    <section className="mx-auto max-w-7xl px-5 pt-12 pb-16 sm:px-8 lg:pt-6 lg:pb-24">
      <div className="grid items-center gap-10 lg:min-h-[min(720px,calc(100dvh-290px))] lg:grid-cols-[minmax(0,11fr)_minmax(0,12fr)] lg:gap-12">
        <div className="relative z-10">
          <h1 className="text-hero">Ask your files. Get the line that proves it.</h1>
          <p className="mt-6 max-w-[34rem] text-lg leading-relaxed">
            Upload PDFs, Word files and notes, then ask in plain words. AskMyStuff answers only from
            what you uploaded and takes you to the exact sentence.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/sign-up">Upload your first file</Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <a href="#how-it-works">See how it works</a>
            </Button>
          </div>
        </div>
        <div className="relative overflow-hidden rounded-lg bg-mint px-6 py-12 sm:px-12 lg:h-full lg:min-h-[540px] lg:p-0">
          <div
            className={cn(
              "transition-opacity duration-300 lg:absolute lg:inset-0 lg:grid lg:place-items-center lg:p-12",
              wide && ready && "opacity-0",
            )}
            aria-hidden={wide && ready}
          >
            <PaperSheet page={page} />
          </div>
          {wide && load3d && (
            <div className="absolute inset-0">
              <PaperPile active={active} still={still} onReady={() => setReady(true)} />
            </div>
          )}
        </div>
      </div>

      <div className="relative z-10 mt-6 grid overflow-hidden rounded-lg border border-hairline bg-canvas lg:grid-cols-[5fr_7fr]">
        <div
          role="group"
          aria-label="Try a question"
          className="flex flex-col border-b border-hairline p-2 lg:border-r lg:border-b-0"
        >
          {PILE.map((item, index) => (
            <button
              key={item.file}
              type="button"
              aria-pressed={index === active}
              onClick={() => setActive(index)}
              className={cn(
                "rounded-sm px-4 py-3 text-left text-base transition-colors duration-150",
                index === active
                  ? "bg-primary font-medium text-white"
                  : "text-ink hover:bg-surface-strong/50",
              )}
            >
              {item.question}
            </button>
          ))}
        </div>
        <div className="flex min-h-40 flex-col justify-center p-6 lg:px-10" aria-live="polite">
          <p key={page.file} className="enter text-title-lg text-ink">
            {page.answer}{" "}
            <span className="inline-grid h-6 min-w-6 place-items-center rounded-sm bg-yellow px-1.5 align-[3px] text-sm font-medium">
              1
            </span>
          </p>
          <p className="mt-3 text-sm text-quiet">
            {page.file}, {page.place.charAt(0).toLowerCase() + page.place.slice(1)}
          </p>
        </div>
      </div>
    </section>
  );
}
