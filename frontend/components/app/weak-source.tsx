import { CircleDashed } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Citation } from "@/lib/types";
import type { OpenCitation } from "./message";

/** Asks the reader to check an answer that rests on one passage which hardly matches it. There is no
 *  opposite of this: the app never says that an answer is certain. */
export function WeakSource({ citations, onOpen }: { citations: Citation[]; onOpen: OpenCitation }) {
  const t = useTranslations("chat");
  const weak = citations.find((citation) => citation.weak);
  if (!weak) return null;
  return (
    <p className="enter mt-3 flex max-w-prose items-start gap-2 text-sm text-body">
      <CircleDashed
        className="mt-0.5 -ml-1 size-4 shrink-0 text-quiet"
        strokeWidth={1.5}
        aria-hidden
      />
      <span>
        {t.rich("weak", {
          open: (text) => (
            <button
              type="button"
              onClick={(event) => onOpen(citations, weak.id, event.currentTarget)}
              className="font-medium text-ink underline underline-offset-4 print:hidden"
            >
              {text}
            </button>
          ),
        })}
      </span>
    </p>
  );
}
