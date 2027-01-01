"use client";

import {
  Brain,
  Calculator,
  ChevronDown,
  CircleAlert,
  Columns2,
  FilePlus2,
  FileText,
  Files,
  ListTree,
  Search,
  Sigma,
  TextQuote,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Spinner } from "@/components/ui/misc";
import { savedText } from "@/lib/api-text";
import { duration, toolLabel, type ToolStep } from "@/lib/chat";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  list_documents: Files,
  search_documents: Search,
  get_outline: ListTree,
  read_pages: FileText,
  summarize_document: TextQuote,
  compare_documents: Columns2,
  calculate: Calculator,
  draw_diagram: Workflow,
  create_files: FilePlus2,
  read_memory: Brain,
  save_memory: Brain,
  update_memory: Brain,
  forget_memory: Brain,
  calculate_table: Sigma,
};

/** One quiet line that opens to show each tool call, its input, result and time. */
export function ToolActivity({ steps, live }: { steps: ToolStep[]; live: boolean }) {
  const t = useTranslations("steps");
  const words = useTranslations();
  const [open, setOpen] = useState(false);
  if (!steps.length) return null;
  const last = steps.at(-1)!;
  const total = steps.reduce((sum, step) => sum + (step.durationMs ?? 0), 0);
  const label =
    live || steps.length === 1 ? toolLabel(t, last) : t("count", { count: steps.length });

  return (
    <div className="mb-3 text-sm">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-ml-2 flex max-w-full items-center gap-2 rounded-sm px-2 py-1.5 text-quiet transition-colors duration-150 hover:bg-ink/5 hover:text-ink"
      >
        {live && last.status === "running" && <Spinner className="shrink-0" />}
        <span className="truncate">{label}</span>
        {!live && <span className="shrink-0 tabular-nums">{duration(t, total)}</span>}
        <ChevronDown
          className={cn("size-4 shrink-0 transition-transform duration-200", open && "rotate-180")}
          strokeWidth={1.5}
          aria-hidden
        />
      </button>
      {open && (
        <ol className="stagger mt-1 divide-y divide-hairline rounded-md border border-hairline">
          {steps.map((step) => {
            const Icon = step.status === "failed" ? CircleAlert : (ICONS[step.name] ?? Search);
            return (
              <li key={step.id} className="flex items-start gap-3 px-4 py-3">
                <Icon
                  className={cn(
                    "mt-0.5 size-4 shrink-0 text-quiet",
                    step.status === "failed" && "text-danger",
                  )}
                  strokeWidth={1.5}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 break-words text-ink">
                  {toolLabel(t, step)}
                  {step.preview && (
                    <span className="block text-quiet">{savedText(words, step.preview)}</span>
                  )}
                </span>
                {step.durationMs !== null ? (
                  <span className="text-quiet tabular-nums">{duration(t, step.durationMs)}</span>
                ) : (
                  <Spinner className="text-quiet" />
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
