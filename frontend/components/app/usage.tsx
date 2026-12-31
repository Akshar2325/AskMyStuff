"use client";

import { Skeleton } from "@/components/ui/misc";
import { useUsage } from "@/lib/queries";
import type { Used } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Close enough to the limit to say so. */
export const nearLimit = ({ used, limit }: Used) => used >= limit * 0.75;

export function UsageBars() {
  const { data: usage, error } = useUsage();
  if (error) return <p>{error.message}</p>;
  if (!usage) return <Skeleton className="h-32" />;
  const time = new Date(usage.resets_at).toLocaleTimeString(undefined, { timeStyle: "short" });
  return (
    <div className="grid gap-5">
      <Bar label="Questions today" value={usage.questions} />
      <Bar label="AI tokens today" value={usage.tokens} />
      <Bar label="Files" value={usage.files} />
      <p className="text-sm text-quiet">Questions and tokens start again at {time}, your time.</p>
    </div>
  );
}

function Bar({ label, value }: { label: string; value: Used }) {
  const share = Math.min(1, value.used / value.limit);
  return (
    <div>
      <p className="flex items-baseline justify-between gap-4 text-sm">
        <span className="font-medium text-ink">{label}</span>
        <span className="tabular-nums">
          {value.used.toLocaleString()} of {value.limit.toLocaleString()}
        </span>
      </p>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={value.limit}
        aria-valuenow={Math.min(value.used, value.limit)}
        className="mt-2 h-2 overflow-hidden rounded-full bg-surface-strong"
      >
        <div
          className={cn("h-full origin-left bg-yellow", share >= 1 && "bg-danger")}
          style={{ transform: `scaleX(${share})` }}
        />
      </div>
    </div>
  );
}
