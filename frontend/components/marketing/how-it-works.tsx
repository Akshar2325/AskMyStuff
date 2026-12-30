"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const STEPS = [
  {
    title: "Add a file",
    text: "Drop in a PDF, Word file, text file or Markdown note. You can add more at any time, even in the middle of a chat.",
  },
  {
    title: "It becomes passages",
    text: "The file is split at its own headings. Each passage remembers its page and section, and long files get an outline that can be read chapter by chapter.",
  },
  {
    title: "A question finds its passage",
    text: "Search looks for matching words and matching meaning at the same time. The answer is written from the passages it finds, and each claim links back to one.",
  },
];

const STRIPS = [
  { section: "Rent", text: "The rent is 1,450 per month, due on the first day of each month." },
  { section: "Deposit", text: "The deposit is held in a separate protected account." },
  {
    section: "Pets",
    text: "The tenant may keep one cat or one small dog with written permission.",
  },
  { section: "Repairs", text: "The tenant must report any leak within 24 hours of noticing it." },
  { section: "Guests", text: "Guests may stay for up to 14 nights in a row." },
];
const MATCH = 2;

/** One rental agreement in three states: whole, split into passages, and searched. */
function Desk({ step, className }: { step: number; className?: string }) {
  return (
    <div className={cn("relative rounded-lg bg-mustard p-5 sm:p-10", className)} aria-hidden>
      <div className="relative mx-auto max-w-md">
        <div
          className={cn(
            "relative z-10 mb-5 ml-auto w-fit rounded-lg bg-primary px-4 py-2.5 text-sm text-white transition-[opacity,transform] duration-500 ease-out",
            step === 2 ? "opacity-100" : "translate-y-2 opacity-0",
          )}
        >
          Can I keep a dog?
        </div>
        <div className="relative">
          <div
            className={cn(
              "absolute inset-0 rounded-xs border border-hairline bg-canvas shadow-md transition-opacity duration-500",
              step > 0 && "opacity-0",
            )}
          />
          {STRIPS.map((strip, index) => {
            const matched = step === 2 && index === MATCH;
            return (
              <div
                key={strip.section}
                style={{ transitionDelay: `${index * 45}ms` }}
                className={cn(
                  "relative flex h-[76px] items-center gap-4 rounded-xs border px-5 transition-[transform,opacity,border-color,box-shadow] duration-500 ease-out",
                  step === 0 && "border-transparent",
                  step > 0 && "border-hairline bg-canvas",
                  step > 0 && (index % 2 ? "translate-x-3" : "-translate-x-3"),
                  matched && "z-10 translate-x-0 scale-[1.04] border-ink/20 shadow-lg",
                )}
              >
                <p
                  className={cn(
                    "flex-1 font-file text-[15px] leading-snug",
                    step === 2 && !matched ? "text-quiet" : "text-ink",
                  )}
                >
                  {matched ? (
                    <mark className="highlight highlight-draw [--draw-delay:450ms]">
                      {strip.text}
                    </mark>
                  ) : (
                    strip.text
                  )}
                </p>
                <span
                  className={cn(
                    "w-16 shrink-0 text-right text-xs text-quiet transition-opacity duration-500",
                    step === 0 && "opacity-0",
                  )}
                >
                  {strip.section}
                </span>
              </div>
            );
          })}
        </div>
        <p
          className={cn(
            "relative z-10 mt-5 max-w-[88%] rounded-lg border border-hairline bg-canvas px-4 py-3 text-sm leading-relaxed text-ink transition-[opacity,transform] delay-500 duration-500 ease-out",
            step === 2 ? "opacity-100" : "translate-y-2 opacity-0 delay-0",
          )}
        >
          Yes, one small dog, with written permission.{" "}
          <span className="rounded-sm bg-yellow px-1.5 py-0.5 text-xs font-medium">1</span>
        </p>
      </div>
    </div>
  );
}

export function HowItWorks() {
  const [step, setStep] = useState(0);
  const items = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    // The current step is the last one whose top has passed the middle of the screen.
    const observer = new IntersectionObserver(
      () => {
        const middle = window.innerHeight / 2;
        const tops = items.current.map((item) => item!.getBoundingClientRect().top);
        setStep(Math.max(0, tops.filter((top) => top < middle).length - 1));
      },
      { rootMargin: "-50% 0px -50% 0px" },
    );
    items.current.forEach((item) => item && observer.observe(item));
    return () => observer.disconnect();
  }, []);

  return (
    <section id="how-it-works" className="mx-auto max-w-7xl px-5 pt-16 sm:px-8 lg:pt-24">
      <h2 className="max-w-3xl text-display-xl">
        From a file you never finished to a straight answer
      </h2>
      <div className="mt-10 grid gap-x-16 lg:mt-4 lg:grid-cols-2">
        <ol className="grid gap-14 lg:block">
          {STEPS.map((item, index) => (
            <li
              key={item.title}
              ref={(element) => {
                items.current[index] = element;
              }}
              className="lg:flex lg:min-h-[64vh] lg:items-center"
            >
              <div
                className={cn(
                  "max-w-md transition-colors duration-300",
                  step !== index && "lg:text-quiet lg:[&_h3]:text-quiet",
                )}
              >
                <h3 className="flex items-baseline gap-4 text-display-md">
                  <span className="text-quiet tabular-nums">{index + 1}</span>
                  {item.title}
                </h3>
                <p className="mt-4 text-lg leading-relaxed">{item.text}</p>
              </div>
              <Desk step={index} className="mt-6 lg:hidden" />
            </li>
          ))}
        </ol>
        <div className="hidden lg:block">
          <div className="sticky top-16 flex h-[calc(100vh-64px)] items-center">
            <Desk step={step} className="w-full" />
          </div>
        </div>
      </div>
    </section>
  );
}
