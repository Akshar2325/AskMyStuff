"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import type { Citation, Passage } from "@/lib/types";
import { cn } from "@/lib/utils";

const NUMBER = /^[^\p{L}]{0,3}[-(]?[\d.,'’ ]+\)?\s?(%|[^\p{L}\d]|\p{L}{2,3})?$/u;

/** The cited rows as they stand in the sheet, with the numbers people see at the edge in Excel. */
export function PassageRows({ passage, citation }: { passage: Passage; citation: Citation }) {
  const t = useTranslations("inside");
  const { header, rows } = passage.table!;
  const first = useRef<HTMLTableRowElement>(null);
  const lines = passage.content.split("\n");
  const used = rows.map(({ number }, index) =>
    citation.rows
      ? citation.rows.includes(number)
      : citation.quotes.some(
          (quote) => lines[index].includes(quote) || quote.includes(lines[index]),
        ),
  );
  const count = used.filter(Boolean).length;
  // A column that is empty in all of these rows would only take room.
  const columns = (header ?? rows[0].cells)
    .map((_, column) => column)
    .filter((column) => rows.some((row) => row.cells[column]));
  const right = (column: number) =>
    rows.every(({ cells }) => !cells[column] || NUMBER.test(cells[column]));

  useEffect(() => {
    first.current?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [passage, citation]);

  const top = "sticky top-0 z-10 bg-canvas shadow-[inset_0_-1px_0_var(--color-border-strong)]";
  const edge = "sticky left-0 bg-canvas pr-3 pl-6 text-right font-sans text-xs text-quiet";
  return (
    <>
      <p className="px-6 pb-4 font-sans text-sm text-body">
        {count ? t("rowsUsed", { count }) : t("allRows")}
      </p>
      <table className="min-w-full border-collapse text-base tabular-nums">
        {header && (
          <thead>
            <tr className="text-left align-bottom">
              <th scope="col" className={cn(edge, top, "z-20 py-2")}>
                <span className="sr-only">{t("row")}</span>
              </th>
              {columns.map((column) => (
                <th
                  key={column}
                  scope="col"
                  className={cn(
                    top,
                    "max-w-64 px-3 py-2 font-sans text-sm font-medium break-words text-ink last:pr-6",
                    right(column) && "text-right",
                  )}
                >
                  {header[column]}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={row.number}
              ref={used[index] && !used.slice(0, index).includes(true) ? first : undefined}
              aria-current={used[index] || undefined}
              className={cn(
                "border-b border-hairline align-top text-ink",
                // Yellow keeps dark letters, also in the dark theme.
                used[index] && "bg-yellow text-on-yellow",
              )}
            >
              <th
                scope="row"
                className={cn(edge, "py-2 font-normal", used[index] && "bg-yellow text-on-yellow")}
              >
                {row.number}
              </th>
              {columns.map((column) => (
                <td
                  key={column}
                  className={cn(
                    "max-w-72 min-w-16 px-3 py-2 break-words last:pr-6",
                    right(column) && "text-right whitespace-nowrap",
                  )}
                >
                  {row.cells[column]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
