"use client";

import { Check, Copy, RefreshCw, ThumbsDown, ThumbsUp } from "lucide-react";
import { memo, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Tip } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { answerOf, textOf, toolSteps } from "@/lib/chat";
import { citationPlace, linkCitations, plainText } from "@/lib/citations";
import { useAction, useFollowUps } from "@/lib/queries";
import type { AnswerData, ChatMessage, Citation, Rating } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ToolActivity } from "./tool-activity";
import { WeakSource } from "./weak-source";

export type OpenCitation = (citations: Citation[], id: string) => void;

/** Shown until the first word arrives: the highlighter goes over a page, line by line. */
export function Reading() {
  return (
    <p role="status" className="enter flex items-center gap-3 text-quiet">
      <svg viewBox="0 0 20 24" className="h-7 w-6 text-ink" aria-hidden>
        <path
          d="M1 1h12l6 6v16H1z"
          className="fill-canvas"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        {[8.5, 12.5, 16.5].map((y, index) => (
          <g key={y}>
            <path
              d={`M4 ${y}h12`}
              className="reading-line stroke-yellow [transform-box:fill-box]"
              style={{ animationDelay: `${index * 260}ms` }}
              strokeWidth="3"
            />
            <path d={`M4 ${y}h12`} stroke="currentColor" strokeWidth="1" opacity="0.5" />
          </g>
        ))}
      </svg>
      Reading your files
    </p>
  );
}

export function UserMessage({ message }: { message: ChatMessage }) {
  return (
    <div className="sent ml-auto w-fit max-w-[85%] rounded-lg bg-bubble px-4 py-3 leading-relaxed break-words whitespace-pre-wrap text-white">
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
  const failed = message.parts.find((part) => part.type === "data-failed")?.data;

  return (
    <article aria-busy={live}>
      <ToolActivity steps={toolSteps(message)} live={live} />
      {text ? (
        <Answer
          text={text}
          live={live}
          citations={citations}
          openChunk={openChunk}
          onOpen={onOpen}
        />
      ) : (
        live && <Reading />
      )}
      {answer && answer.citations.length > 0 && (
        <Sources citations={answer.citations} openChunk={openChunk} onOpen={onOpen} />
      )}
      {answer && <WeakSource citations={answer.citations} onOpen={onOpen} />}
      {failed && !live && <Failed text={failed.message} onRetry={onRegenerate} />}
      {!live && text && <Actions answer={answer} text={text} onRegenerate={onRegenerate} />}
    </article>
  );
});

/** Questions the cited files can answer too. Shown under the newest answer only. */
export function FollowUps({
  threadId,
  messageId,
  onAsk,
}: {
  threadId: string;
  messageId: string;
  onAsk: (question: string) => void;
}) {
  const { data: questions } = useFollowUps(threadId, messageId);
  if (!questions?.length) return null;
  return (
    <section aria-label="Ask next" className="enter print:hidden">
      <ul className="border-t border-hairline">
        {questions.map((question) => (
          <li key={question} className="border-b border-hairline">
            <button
              type="button"
              onClick={() => onAsk(question)}
              className="w-full px-1 py-2.5 text-left text-sm text-ink"
            >
              <span className="hover-highlight box-decoration-clone">{question}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Failed({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="my-3 flex items-center gap-4 rounded-md bg-cream p-4 text-ink">
      <p className="flex-1">{text}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

function Answer({
  text,
  live,
  citations,
  openChunk,
  onOpen,
}: {
  text: string;
  live: boolean;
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
            "chip-in mx-0.5 inline-grid h-5 min-w-5 place-items-center rounded-xs bg-yellow px-1 align-[1px] font-sans text-xs font-medium text-on-yellow tabular-nums transition-colors duration-150",
            citation && "hover:bg-on-yellow hover:text-yellow",
            citation &&
              citation.chunk_id === openChunk &&
              "bg-on-yellow text-yellow ring-1 ring-yellow",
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
    <div className="answer text-ink" data-live={live || undefined}>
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
    <ul className="stagger mt-4 grid gap-1" aria-label="Sources">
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
  const [copied, setCopied] = useState(false);
  const [rating, setRating] = useState<Rating>(answer?.rating ?? null);
  const [explaining, setExplaining] = useState(false);
  const send = (next: Rating, note?: string) =>
    api("/feedback", {
      method: "POST",
      body: { message_id: answer!.messageId, rating: next, note },
    });
  const rate = useAction((next: Rating) => send(next));
  const explain = useAction((note: string) => send("down", note), { done: "Thank you" });
  const choose = (value: "up" | "down") => {
    const next = rating === value ? null : value;
    setRating(next);
    setExplaining(next === "down");
    rate.mutate(next, { onError: () => setRating(rating) });
  };
  const small = "size-8 text-quiet";
  return (
    <>
      <div className="enter mt-3 -ml-2 flex gap-0.5 print:hidden">
        <Tip label={copied ? "Copied" : "Copy answer"}>
          <Button
            variant="ghost"
            size="icon"
            className={small}
            aria-label="Copy answer"
            onClick={async () => {
              await navigator.clipboard.writeText(plainText(text));
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }}
          >
            {copied ? (
              <Check key="done" className="pop text-success" strokeWidth={2} />
            ) : (
              <Copy strokeWidth={1.5} />
            )}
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
              <RefreshCw
                className="transition-transform duration-500 ease-out hover:rotate-180"
                strokeWidth={1.5}
              />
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
                <ThumbsUp className={rating === "up" ? "pop" : ""} strokeWidth={1.5} />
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
                <ThumbsDown className={rating === "down" ? "pop" : ""} strokeWidth={1.5} />
              </Button>
            </Tip>
          </>
        )}
      </div>
      {explaining && (
        <form
          className="enter mt-2 max-w-md print:hidden"
          onSubmit={(event) => {
            event.preventDefault();
            const note = String(new FormData(event.currentTarget).get("note")).trim();
            setExplaining(false);
            if (note) explain.mutate(note);
          }}
        >
          <Field
            label="What was wrong?"
            name="note"
            hint="The owner of this site reads this, without your question or your files."
            maxLength={1000}
            autoFocus
          />
          <div className="mt-3 flex gap-2">
            <Button type="submit" size="sm">
              Send
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setExplaining(false)}>
              No thanks
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
