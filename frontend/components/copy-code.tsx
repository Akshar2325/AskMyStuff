"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Text to copy, such as a command. The words come from outside, because the guides are server pages
 * that send no words to the browser.
 */
export function CopyCode({
  text,
  copy,
  copied,
  label,
  onFailed,
  className,
}: {
  text: string;
  copy: string;
  copied: string;
  /** For screen readers, if the text around it does not say what this is. */
  label?: string;
  onFailed?: () => void;
  className?: string;
}) {
  const [done, setDone] = useState(false);
  const Icon = done ? Check : Copy;
  return (
    <div
      className={cn(
        "flex items-start gap-1 rounded-md border border-hairline bg-surface-soft pr-1.5",
        className,
      )}
    >
      <pre
        aria-label={label}
        role={label ? "group" : undefined}
        className="min-w-0 flex-1 py-3 pl-4 font-mono text-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap text-ink"
      >
        <code>{text}</code>
      </pre>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setDone(true);
            setTimeout(() => setDone(false), 1600);
          } catch {
            onFailed?.();
          }
        }}
        aria-label={copy}
        title={copy}
        className="mt-1.5 grid size-9 shrink-0 place-items-center rounded-sm text-quiet transition-colors duration-150 hover:bg-ink/5 hover:text-ink"
      >
        <Icon
          key={String(done)}
          className={cn("size-4", done && "pop text-success")}
          strokeWidth={done ? 2 : 1.5}
          aria-hidden
        />
        <span role="status" className="sr-only">
          {done && copied}
        </span>
      </button>
    </div>
  );
}
