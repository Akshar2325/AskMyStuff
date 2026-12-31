"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { CHIP } from "@/components/answer-text";
import {
  amountText,
  calculations,
  plainFunction,
  writtenOut,
  type Calculation,
} from "@/lib/calculation";
import type { ToolStep } from "@/lib/chat";
import { citationPlace } from "@/lib/citations";
import type { Citation } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { OpenCitation } from "./message";

const SHOWN = 6;
type Props = { citations: Citation[]; onOpen: OpenCitation };

/** Each sum behind an answer: the numbers, where they stand, and what came out. */
export function Calculations({ steps, ...props }: Props & { steps: ToolStep[] }) {
  return calculations(steps).map((calculation) => (
    <Sheet key={calculation.id} calculation={calculation} {...props} />
  ));
}

function Sheet({ calculation, citations, onOpen }: Props & { calculation: Calculation }) {
  const t = useTranslations("chat.calculation");
  const source = useTranslations("chat.source");
  const locale = useLocale();
  const [all, setAll] = useState(false);
  const { values, result } = calculation;
  const plain = plainFunction(calculation);
  const number = (amount: string) => amountText(locale, amount);
  const long = values.length > SHOWN + 1;
  return (
    <table className="enter mt-4 w-full max-w-lg border-y border-ink text-sm text-ink">
      <caption className="pb-1.5 text-left text-xs text-quiet">{t("title")}</caption>
      <tbody>
        {values.map(({ name, label, amount, source: id }, index) => {
          const citation = citations.find((each) => each.id === id);
          return (
            <tr
              key={name}
              // On paper all of them are needed.
              className={cn(
                "border-b border-hairline",
                long && !all && index >= SHOWN && "hidden print:table-row",
              )}
            >
              <th scope="row" className="py-2 pr-4 text-left font-normal break-words">
                {label}
                {id === "question" && (
                  <span className="block text-xs text-quiet">{t("question")}</span>
                )}
              </th>
              <td className="py-2 text-right whitespace-nowrap tabular-nums">
                {number(amount)}
                <span className="ml-1.5 inline-block w-7 text-left">
                  {citation && (
                    <button
                      type="button"
                      data-chunk={citation.chunk_id}
                      onClick={(event) => onOpen(citations, id, event.currentTarget)}
                      aria-label={source("open", {
                        number: citation.number,
                        file: citation.document_name,
                        place: citationPlace(source, citation),
                      })}
                      className={cn(CHIP, "hover:bg-on-yellow hover:text-yellow")}
                    >
                      {citation.number}
                    </button>
                  )}
                </span>
              </td>
            </tr>
          );
        })}
        {long && !all && (
          <tr className="border-b border-hairline print:hidden">
            <td colSpan={2}>
              <button
                type="button"
                onClick={() => setAll(true)}
                className="w-full py-2 text-left text-quiet underline-offset-4 hover:text-ink hover:underline"
              >
                {t("all", { count: values.length })}
              </button>
            </td>
          </tr>
        )}
      </tbody>
      <tfoot>
        {!plain && (
          <tr>
            <td colSpan={2} className="pt-2 text-right break-words text-quiet tabular-nums">
              {writtenOut(calculation, number, t)}
            </td>
          </tr>
        )}
        <tr>
          <th scope="row" className="py-2 pr-4 text-left font-medium">
            {t(plain ?? "result")}
          </th>
          <td className="py-2 text-right text-base font-medium whitespace-nowrap tabular-nums">
            {number(result)}
            <span className="ml-1.5 inline-block w-7" />
          </td>
        </tr>
      </tfoot>
    </table>
  );
}
