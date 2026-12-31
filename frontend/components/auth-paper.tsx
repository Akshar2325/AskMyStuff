"use client";

import { gapAfter } from "@/components/marketing/line-breaks";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Mark } from "@/components/logo";
import { pilePages } from "@/components/marketing/pile-content";
import { usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

/** The page shown for each field. Typing a password turns the paper over. */
const PAGE_FOR: Record<string, number> = { name: 3, email: 0 };

/** A pile of paper that follows the form: another page for each field, face down for passwords. */
export function AuthPaper() {
  const t = useTranslations("paper");
  const [page, setPage] = useState(0);
  // Kept with its page, so the paper turns back when the next page has no password field.
  const path = usePathname();
  const [turnedOn, setTurnedOn] = useState<string | null>(null);
  const turned = turnedOn === path;

  useEffect(() => {
    const follow = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLInputElement)) return;
      setTurnedOn(event.target.name === "password" ? path : null);
      const next = PAGE_FOR[event.target.name];
      if (next !== undefined) setPage(next);
    };
    document.addEventListener("focusin", follow);
    return () => document.removeEventListener("focusin", follow);
  }, [path]);

  const { question, title, before, heading, lead, line, rest, answer } = pilePages(t)[page];
  return (
    <div className="mx-auto w-full max-w-lg [perspective:1400px]">
      <p
        key={question}
        className="sent mb-6 ml-auto w-fit rounded-lg bg-bubble px-4 py-3 text-white"
      >
        {question}
      </p>
      <div
        data-theme="light"
        data-turned={turned}
        className="relative font-file text-lg leading-relaxed"
      >
        <div className="absolute inset-0 translate-x-4 translate-y-3 rotate-3 rounded-xs bg-paper shadow-md" />
        <div className="absolute inset-0 -translate-x-3 translate-y-2 -rotate-3 rounded-xs bg-paper shadow-md" />
        <div
          className={cn(
            "relative transition-transform duration-700 ease-out [transform-style:preserve-3d]",
            turned && "[transform:rotateY(180deg)]",
          )}
        >
          <div className="min-h-88 -rotate-1 rounded-xs bg-paper p-8 shadow-xl [backface-visibility:hidden] xl:p-10">
            <div key={title} className="enter">
              <p className="text-2xl font-medium text-ink">{title}</p>
              <p className="mt-3 text-quiet">{before[0]}</p>
              <p className="mt-5 text-xl font-medium text-ink">{heading}</p>
              <p className="mt-2 text-ink">
                {lead}
                {gapAfter(lead)}
                <span className="highlight highlight-draw [--draw-delay:450ms]">{line}</span>
                {gapAfter(line)}
                {rest}
              </p>
            </div>
          </div>
          <div className="absolute inset-0 grid -rotate-1 place-content-center justify-items-center gap-4 rounded-xs bg-paper text-center shadow-xl [backface-visibility:hidden] [transform:rotateY(180deg)]">
            <Mark className="h-12 w-10 text-ink" />
            <p className="max-w-56 text-quiet">{t("faceDown")}</p>
          </div>
        </div>
      </div>
      <p
        className={cn(
          "mt-8 w-fit max-w-[88%] rounded-lg bg-canvas px-4 py-3 text-ink transition-opacity duration-300",
          turned && "opacity-0",
        )}
      >
        {answer}
        {gapAfter(answer)}
        <span className="inline-grid h-5 min-w-5 place-items-center rounded-xs bg-yellow px-1 align-[1px] text-xs font-medium text-on-yellow">
          1
        </span>
      </p>
    </div>
  );
}
