"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/misc";
import { useErrorText } from "@/lib/api-text";
import { useUsage } from "@/lib/queries";
import type { Used } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Close enough to the limit to say so. */
export const nearLimit = ({ used, limit }: Used) => used >= limit * 0.75;

export function UsageBars() {
  const t = useTranslations("settings.usage");
  const format = useFormatter();
  const errorText = useErrorText();
  const { data: usage, error } = useUsage();
  if (error) return <p>{errorText(error)}</p>;
  if (!usage) return <Skeleton className="h-32" />;
  const time = format.dateTime(new Date(usage.resets_at), { timeStyle: "short" });
  return (
    <div className="grid gap-5">
      <Bar label={t("questions")} value={usage.questions} />
      <Bar label={t("tokens")} value={usage.tokens} />
      <Bar label={t("files")} value={usage.files} />
      <p className="text-sm text-quiet">{t("resets", { time })}</p>
    </div>
  );
}

export function Bar({ label, value }: { label: string; value: Used }) {
  const t = useTranslations("settings.usage");
  const share = Math.min(1, value.used / value.limit);
  return (
    <div>
      <p className="flex items-baseline justify-between gap-4 text-sm">
        <span className="font-medium text-ink">{label}</span>
        <span>{t("value", value)}</span>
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
