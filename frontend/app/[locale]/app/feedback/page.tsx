"use client";

import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Page } from "@/components/app/shell";
import { Skeleton } from "@/components/ui/misc";
import { duration } from "@/lib/chat";
import { useFeedback } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** For the owner of the site, listed in ADMIN_EMAILS. The API answers everyone else with a 404. */
export default function FeedbackPage() {
  const t = useTranslations("feedback");
  const steps = useTranslations("steps");
  const format = useFormatter();
  const { data, error } = useFeedback();
  if (error)
    return (
      <Page title={t("goneTitle")} intro={t("goneText")}>
        {null}
      </Page>
    );
  return (
    <Page title={t("title")} intro={t("intro")}>
      {!data && <Skeleton className="h-40" />}
      {data && data.ratings.length === 0 && <p>{t("empty")}</p>}
      {data && data.ratings.length > 0 && (
        <>
          <h2 className="text-title-sm">{t("byModel")}</h2>
          <ul className="mt-4 grid gap-5">
            {data.models.map((row) => {
              const all = row.up + row.down;
              return (
                <li key={row.model ?? "none"}>
                  <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                    <span className="font-medium text-ink">{row.model ?? t("unfinished")}</span>
                    <span className="tabular-nums">
                      {t("score", {
                        share: row.up / all,
                        count: all,
                        time: duration(steps, row.latency_ms),
                      })}
                    </span>
                  </p>
                  <div aria-hidden className="mt-2 h-2 overflow-hidden rounded-full bg-peach">
                    <div
                      className="h-full origin-left bg-mint"
                      style={{ transform: `scaleX(${row.up / all})` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          <h2 className="mt-12 text-title-sm">{t("newest")}</h2>
          <ul className="mt-4 divide-y divide-hairline border-y border-hairline">
            {data.ratings.map((row, index) => {
              const good = row.rating === "up";
              const Icon = good ? ThumbsUp : ThumbsDown;
              return (
                <li key={index} className="flex gap-4 py-4">
                  <span
                    className={cn(
                      "grid size-8 shrink-0 place-items-center rounded-full text-ink",
                      good ? "bg-mint" : "bg-peach",
                    )}
                  >
                    <Icon
                      className="size-4"
                      strokeWidth={1.5}
                      role="img"
                      aria-label={t(good ? "good" : "bad")}
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={cn("break-words", row.note ? "text-ink" : "text-quiet")}>
                      {row.note ?? t("noComment")}
                    </p>
                    <p className="mt-1 text-sm text-quiet">
                      {format.list(
                        [
                          format.dateTime(new Date(row.created_at), {
                            dateStyle: "medium",
                            timeStyle: "short",
                          }),
                          row.model,
                          t("sources", { count: row.sources }),
                          t("steps", { count: row.steps }),
                          row.latency_ms !== null && duration(steps, row.latency_ms),
                        ].filter((fact) => typeof fact === "string"),
                        { type: "unit" },
                      )}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Page>
  );
}
