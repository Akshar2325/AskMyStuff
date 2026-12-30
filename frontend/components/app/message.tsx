"use client";

import { Copy, RefreshCw, ThumbsDown, ThumbsUp } from "lucide-react";
import { memo, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { answerOf, textOf, toolSteps } from "@/lib/chat";
import { citationPlace, linkCitations, plainText } from "@/lib/citations";
import { useAction } from "@/lib/queries";
import type { AnswerData, ChatMessage, Citation, Rating } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ToolActivity } from "./tool-activity";

export type OpenCitation = (citations: Citation[], id: string) => void;

export function UserMessage({ message }: { message: ChatMessage }) {
  return (
    <div className="ml-auto w-fit max-w-[85%] rounded-lg bg-primary px-4 py-3 leading-relaxed break-words whitespace-pre-wrap text-white">
      {textOf(message)}
    </div>
  );
}

export const AssistantMessage = memo(function AssistantMessage({
  message,
  live,
  openChunk,
  onOpen,
  onRegenerate,
}: {
  message: ChatMessage;
  /** True while this answer is still being written. */
  live: boolean;
  /** The passage shown in the side panel, so its chip can be marked. */
  openChunk: string | null;
  onOpen: OpenCitation;
  onRegenerate?: () => void;
}) {
  const answer = answerOf(message);
  const text = textOf(message);
  const citations = answer?.citations ?? (live ? null : []);

  return (
    <article aria-busy={live}>
      <ToolActivity steps={toolSteps(message)} live={live} />
      {text ? (
        <Answer text={text} citations={citations} openChunk={openChunk} onOpen={onOpen} />
      ) : (
        live && (
          <p className="text-quiet" role="status">
            Reading your files
          </p>
        )
      )}
      {answer && answer.citations.length > 0 && (
        <Sources citations={answer.citations} openChunk={openChunk} onOpen={onOpen} />
      )}
      {!live && text && <Actions answer={answer} text={text} onRegenerate={onRegenerate} />}
    </article>
  );
});

function Answer({
  text,
  citations,
  openChunk,
  onOpen,
}: {
  text: string;
  citations: Citation[] | null;
  openChunk: string | null;
  onOpen: OpenCitation;
}) {
  const components: Components = {
    a({ href, children }) {
      const id = href?.startsWith("#cite-") ? href.slice("#cite-".length) : null;
      if (id === null) {
        return (
          <a href={href} target="_blank" rel="noopener noreferrer nofollow">
            {children}
          </a>
        );
      }
      const citation = citations?.find((item) => item.id === id);
      return (
        <button
          type="button"
          disabled={!citation}
          onClick={() => citation && onOpen(citations!, id)}
          aria-label={
            citation
              ? `Source ${citation.number}: ${citation.document_name}, ${citationPlace(citation)}`
              : `Source ${children}`
          }
          className={cn(
            "mx-0.5 inline-grid h-5 min-w-5 place-items-center rounded-xs bg-yellow px-1 align-[1px] font-sans text-xs font-medium text-ink tabular-nums transition-colors duration-150",
            citation && "hover:bg-ink hover:text-yellow",
            citation && citation.chunk_id === openChunk && "bg-ink text-yellow",
          )}
        >
          {children}
        </button>
      );
    },
    // An image address could carry private text to another server, so images are never loaded.
    img: () => null,
    table: ({ children }) => (
      <div className="overflow-x-auto">
        <table>{children}</table>
      </div>
    ),
  };
  return (
    <div className="answer text-ink">
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={components}
      >
        {linkCitations(text, citations)}
      </Markdown>
    </div>
  );
}

function Sources({
  citations,
  openChunk,
  onOpen,
}: {
  citations: Citation[];
  openChunk: string | null;
  onOpen: OpenCitation;
}) {
  return (
    <ul className="mt-4 grid gap-1" aria-label="Sources">
      {citations.map((citation) => (
        <li key={citation.id}>
          <button
            type="button"
            onClick={() => onOpen(citations, citation.id)}
            className={cn(
              "-ml-2 flex max-w-full items-baseline gap-2.5 rounded-sm px-2 py-1 text-left text-sm transition-colors duration-150 hover:bg-ink/5",
              citation.chunk_id === openChunk && "bg-ink/5",
            )}
          >
            <span className="text-quiet tabular-nums">{citation.number}</span>
            <span className="min-w-0">
              <span className="font-medium break-words text-ink">{citation.document_name}</span>{" "}
              <span className="text-quiet">{citationPlace(citation)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Actions({
  answer,
  text,
  onRegenerate,
}: {
  answer: AnswerData | null;
  text: string;
  onRegenerate?: () => void;
}) {
  const [rating, setRating] = useState<Rating>(answer?.rating ?? null);
  const rate = useAction((next: Rating) =>
    api("/feedback", { method: "POST", body: { message_id: answer!.messageId, rating: next } }),
  );
  const choose = (value: "up" | "down") => {
    const next = rating === value ? null : value;
    setRating(next);
    rate.mutate(next, { onError: () => setRating(rating) });
  };
  const small = "size-8 text-quiet";
  return (
    <div className="mt-3 -ml-2 flex gap-0.5">
      <Tip label="Copy answer">
        <Button
          variant="ghost"
          size="icon"
          className={small}
          aria-label="Copy answer"
          onClick={async () => {
            await navigator.clipboard.writeText(plainText(text));
            toast.success("Answer copied");
          }}
        >
          <Copy strokeWidth={1.5} />
        </Button>
      </Tip>
      {onRegenerate && (
        <Tip label="Answer again">
          <Button
            variant="ghost"
            size="icon"
            className={small}
            aria-label="Answer again"
            onClick={onRegenerate}
          >
            <RefreshCw strokeWidth={1.5} />
          </Button>
        </Tip>
      )}
      {answer && (
        <>
          <Tip label="Good answer">
            <Button
              variant="ghost"
              size="icon"
              className={cn(small, "aria-pressed:bg-mint aria-pressed:text-ink")}
              aria-label="Good answer"
              aria-pressed={rating === "up"}
              onClick={() => choose("up")}
            >
              <ThumbsUp strokeWidth={1.5} />
            </Button>
          </Tip>
          <Tip label="Bad answer">
            <Button
              variant="ghost"
              size="icon"
              className={cn(small, "aria-pressed:bg-peach aria-pressed:text-ink")}
              aria-label="Bad answer"
              aria-pressed={rating === "down"}
              onClick={() => choose("down")}
            >
              <ThumbsDown strokeWidth={1.5} />
            </Button>
          </Tip>
        </>
      )}
    </div>
  );
}
