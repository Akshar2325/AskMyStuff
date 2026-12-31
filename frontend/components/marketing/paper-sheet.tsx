import { gapAfter } from "./line-breaks";
import { cn } from "@/lib/utils";
import type { PilePage } from "./pile-content";

/** One page as plain HTML. Shown on phones, before the 3D pile loads, and without WebGL. */
export function PaperSheet({ page, className }: { page: PilePage; className?: string }) {
  return (
    <div data-theme="light" className={cn("relative mx-auto w-full max-w-md", className)}>
      <div className="absolute inset-0 translate-x-3 translate-y-3 rotate-3 rounded-xs border border-hairline bg-paper" />
      <div className="absolute inset-0 -translate-x-2 translate-y-2 -rotate-2 rounded-xs border border-hairline bg-paper" />
      <div
        key={page.question}
        className="enter relative rounded-xs border border-hairline bg-paper p-6 font-file text-[15px] leading-relaxed shadow-lg sm:p-8"
      >
        <p className="text-xl font-medium text-ink">{page.title}</p>
        <p className="mt-3 text-quiet">{page.before[0]}</p>
        <p className="mt-4 text-lg font-medium text-ink">{page.heading}</p>
        <p className="mt-1">
          {page.lead}
          {gapAfter(page.lead)}
          <mark className="highlight highlight-draw [--draw-delay:350ms]">{page.line}</mark>
          {gapAfter(page.line)}
          {page.rest}
        </p>
        <p className="mt-3 text-quiet">{page.after[0]}</p>
      </div>
    </div>
  );
}
