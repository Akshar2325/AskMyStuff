"use client";

import { Check, Copy, RefreshCw, ThumbsDown, ThumbsUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { memo, useState } from "react";
import { AnswerText, CHIP, QUESTION } from "@/components/answer-text";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Tip } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { answerText, isStartOfFixedReply, savedText } from "@/lib/api-text";
import { answerOf, isWaiting, textOf, toolSteps } from "@/lib/chat";
import { describeModel } from "@/lib/chat-model";
import { citationPlace, plainText } from "@/lib/citations";
import { useAction, useFollowUps } from "@/lib/queries";
import type { AnswerData, ChatMessage, Citation, Rating } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ToolActivity } from "./tool-activity";
import { WeakSource } from "./weak-source";

export type OpenCitation = (citations: Citation[], id: string) => void;

/** Shown until the first word arrives: the highlighter goes over a page, line by line. */
export function Reading() {
  const t = useTranslations("chat");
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
      {t("reading")}
    </p>
  );
}

/** Too many people ask at once: three pages in a queue, and the light goes from one to the next. */
function Waiting() {
  const t = useTranslations("chat");
  return (
    <p role="status" className="enter mt-3 flex items-center gap-3 text-quiet">
      <span className="flex shrink-0 gap-1" aria-hidden>
        {[0, 1, 2].map((place) => (
          <svg key={place} viewBox="0 0 20 24" className="h-6 w-5 text-ink">
            <path
              d="M1 1h12l6 6v16H1z"
              className="fill-canvas"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <path
              d="M4 13h12"
              className="reading-line stroke-yellow [transform-box:fill-box]"
              style={{ animationDelay: `${place * 400}ms` }}
              strokeWidth="4"
            />
          </svg>
        ))}
      </span>
      {t("waiting")}
    </p>
  );
}

/** Older messages stay on the page, but the AI only has a summary of them. */
export function Summarized() {
  const t = useTranslations("chat");
  return (
    <p className="flex items-center gap-4 text-xs text-quiet before:h-px before:flex-1 before:bg-hairline after:h-px after:flex-1 after:bg-hairline print:hidden">
      <span className="max-w-[75%] text-center">{t("summarized")}</span>
    </p>
  );
}

export function UserMessage({ message }: { message: ChatMessage }) {
  return <div className={cn("sent", QUESTION)}>{textOf(message)}</div>;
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
  const words = useTranslations();
  const written = answerText(words, textOf(message));
  const text = live && isStartOfFixedReply(written) ? "" : written;
  const citations = answer?.citations ?? (live ? null : []);
  const waiting = live && isWaiting(message);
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
        live && !waiting && <Reading />
      )}
      {waiting && <Waiting />}
      {answer && answer.citations.length > 0 && (
        <Sources citations={answer.citations} openChunk={openChunk} onOpen={onOpen} />
      )}
      {answer && <WeakSource citations={answer.citations} onOpen={onOpen} />}
      {failed && !live && <Failed text={savedText(words, failed.message)} onRetry={onRegenerate} />}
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
  const t = useTranslations("chat");
  const { data: questions } = useFollowUps(threadId, messageId);
  if (!questions?.length) return null;
  return (
    <section aria-label={t("askNext")} className="enter print:hidden">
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
  const t = useTranslations("common");
  return (
    <div role="alert" className="my-3 flex items-center gap-4 rounded-md bg-cream p-4 text-ink">
      <p className="flex-1">{text}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          {t("tryAgain")}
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
  const t = useTranslations("chat.source");
  return (
    <AnswerText text={text} live={live} citations={citations}>
      {(id, children) => {
        const citation = citations?.find((item) => item.id === id);
        return (
          <button
            type="button"
            disabled={!citation}
            onClick={() => citation && onOpen(citations!, id)}
            aria-label={
              citation
                ? t("open", {
                    number: citation.number,
                    file: citation.document_name,
                    place: citationPlace(t, citation),
                  })
                : t("number", { number: Number(children) })
            }
            className={cn(
              CHIP,
              citation && "hover:bg-on-yellow hover:text-yellow",
              citation &&
                citation.chunk_id === openChunk &&
                "bg-on-yellow text-yellow ring-1 ring-yellow",
            )}
          >
            {children}
          </button>
        );
      }}
    </AnswerText>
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
  const t = useTranslations("chat.source");
  return (
    <ul className="stagger mt-4 grid gap-1" aria-label={t("list")}>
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
              <span className="text-quiet">{citationPlace(t, citation)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The model that wrote the answer, which can be another one than the reader chose. */
function WrittenBy({ model }: { model: string }) {
  const t = useTranslations("chat.answer");
  const { name, provider } = describeModel(model);
  return (
    <p className="ml-2 text-xs text-quiet">
      <span className="sr-only">{t("by")} </span>
      {name} · {provider}
    </p>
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
  const t = useTranslations("chat.answer");
  const [copied, setCopied] = useState(false);
  const [rating, setRating] = useState<Rating>(answer?.rating ?? null);
  const [explaining, setExplaining] = useState(false);
  const send = (next: Rating, note?: string) =>
    api("/feedback", {
      method: "POST",
      body: { message_id: answer!.messageId, rating: next, note },
    });
  const rate = useAction((next: Rating) => send(next));
  const explain = useAction((note: string) => send("down", note), { done: t("thanks") });
  const choose = (value: "up" | "down") => {
    const next = rating === value ? null : value;
    setRating(next);
    setExplaining(next === "down");
    rate.mutate(next, { onError: () => setRating(rating) });
  };
  const small = "size-8 text-quiet";
  return (
    <>
      <div className="enter mt-3 -ml-2 flex flex-wrap items-center gap-0.5 print:hidden">
        <Tip label={t(copied ? "copied" : "copy")}>
          <Button
            variant="ghost"
            size="icon"
            className={small}
            aria-label={t("copy")}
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
          <Tip label={t("again")}>
            <Button
              variant="ghost"
              size="icon"
              className={small}
              aria-label={t("again")}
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
            <Tip label={t("good")}>
              <Button
                variant="ghost"
                size="icon"
                className={cn(small, "aria-pressed:bg-mint aria-pressed:text-ink")}
                aria-label={t("good")}
                aria-pressed={rating === "up"}
                onClick={() => choose("up")}
              >
                <ThumbsUp className={rating === "up" ? "pop" : ""} strokeWidth={1.5} />
              </Button>
            </Tip>
            <Tip label={t("bad")}>
              <Button
                variant="ghost"
                size="icon"
                className={cn(small, "aria-pressed:bg-peach aria-pressed:text-ink")}
                aria-label={t("bad")}
                aria-pressed={rating === "down"}
                onClick={() => choose("down")}
              >
                <ThumbsDown className={rating === "down" ? "pop" : ""} strokeWidth={1.5} />
              </Button>
            </Tip>
          </>
        )}
        {answer?.model && answer.model !== "offline" && <WrittenBy model={answer.model} />}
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
          <Field label={t("why")} name="note" hint={t("whyHint")} maxLength={1000} autoFocus />
          <div className="mt-3 flex gap-2">
            <Button type="submit" size="sm">
              {t("send")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setExplaining(false)}>
              {t("noThanks")}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
