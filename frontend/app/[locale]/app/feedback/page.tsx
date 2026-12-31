"use client";

import { ThumbsDown, ThumbsUp } from "lucide-react";
import { Page } from "@/components/app/shell";
import { Skeleton } from "@/components/ui/misc";
import { duration } from "@/lib/chat";
import { useFeedback } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** For the owner of the site, listed in ADMIN_EMAILS. The API answers everyone else with a 404. */
export default function FeedbackPage() {
  const { data, error } = useFeedback();
  if (error)
    return (
      <Page title="This page isn’t here" intro="It may have been moved.">
        {null}
      </Page>
    );
  return (
    <Page
      title="Feedback"
      intro="How people rate the answers. Their questions, answers and files are private, so they are not shown here."
    >
      {!data && <Skeleton className="h-40" />}
      {data && data.ratings.length === 0 && <p>Nobody has rated an answer yet.</p>}
      {data && data.ratings.length > 0 && (
        <>
          <h2 className="text-title-sm">By model</h2>
          <ul className="mt-4 grid gap-5">
            {data.models.map((row) => {
              const all = row.up + row.down;
              return (
                <li key={row.model ?? "none"}>
                  <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                    <span className="font-medium text-ink">
                      {row.model ?? "Unfinished answers"}
                    </span>
                    <span className="tabular-nums">
                      {Math.round((row.up / all) * 100)}% good of {all}, {duration(row.latency_ms)}{" "}
                      on average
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
          <h2 className="mt-12 text-title-sm">Newest ratings</h2>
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
                      aria-label={good ? "Good answer" : "Bad answer"}
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={cn("break-words", row.note ? "text-ink" : "text-quiet")}>
                      {row.note ?? "No comment"}
                    </p>
                    <p className="mt-1 text-sm text-quiet">
                      {[
                        new Date(row.created_at).toLocaleString(undefined, {
                          dateStyle: "medium",
                          timeStyle: "short",
                        }),
                        row.model,
                        `${row.sources} ${row.sources === 1 ? "source" : "sources"}`,
                        `${row.steps} ${row.steps === 1 ? "step" : "steps"}`,
                        row.latency_ms !== null && duration(row.latency_ms),
                      ]
                        .filter(Boolean)
                        .join(", ")}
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
