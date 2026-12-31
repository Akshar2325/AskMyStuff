/* eslint-disable @next/next/no-html-link-for-pages --
   These pages send no referrer, and a browser then hides where a request comes from. The API refuses
   such requests, so going from here into the app has to load a new page. */
import { CircleDashed } from "lucide-react";
import { AnswerText, CHIP, QUESTION } from "@/components/answer-text";
import { Mark } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { citationPlace } from "@/lib/citations";
import type { SharedChat, SharedMessage, SharedSource } from "@/lib/types";
import { cn } from "@/lib/utils";

/** The frame of everything under /share. Drawn on the server, and readable without scripts. */
export function SharedPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col px-5 sm:px-8">
      <header className="flex h-16 shrink-0 items-center justify-between print:hidden">
        <a href="/" className="inline-flex items-center gap-2 text-base font-medium text-ink">
          <Mark />
          AskMyStuff
        </a>
        <ThemeToggle />
      </header>
      {children}
    </div>
  );
}

/** For a link that is off, or a server that is not there yet. */
export function SharedNotice({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children?: React.ReactNode;
}) {
  return (
    <main className="flex flex-1 flex-col items-start justify-center gap-5 pb-32">
      <svg viewBox="0 0 20 24" className="h-16 w-14 text-ink" aria-hidden>
        <path d="M1 1h12l6 6v16H1z" fill="none" stroke="currentColor" strokeWidth="0.8" />
        <path
          d="M4 9h12M4 13h12M4 17h7"
          stroke="currentColor"
          strokeWidth="0.8"
          strokeDasharray="1.5 1.5"
          opacity="0.5"
        />
      </svg>
      <h1 className="text-display-md">{title}</h1>
      <p className="max-w-md text-lg leading-relaxed">{text}</p>
      {children}
    </main>
  );
}

const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

export function SharedConversation({ chat }: { chat: SharedChat }) {
  return (
    <>
      <main className="pt-10 sm:pt-14">
        <h1 className="text-display-md break-words">{chat.title}</h1>
        <p className="mt-3 flex flex-wrap gap-x-2 text-sm text-quiet">
          <span>A copy shared by someone using AskMyStuff</span>
          <span aria-hidden className="hidden sm:inline">
            ·
          </span>
          <time dateTime={chat.shared_at}>{day.format(new Date(chat.shared_at))}</time>
        </p>
        <div className="mt-8 grid grid-cols-1 gap-10 border-t border-hairline pt-10">
          {chat.messages.map((message, index) => (
            <Message key={index} message={message} turn={index} />
          ))}
        </div>
      </main>
      <footer className="mt-16 border-t border-hairline pt-8 pb-16">
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-5 print:hidden">
          <div className="max-w-sm">
            <h2 className="text-title-sm">Ask your own files</h2>
            <p className="mt-1 text-sm leading-relaxed">
              Add a PDF or a note, ask in plain words, and see the sentence each answer comes from.
            </p>
          </div>
          <Button asChild variant="secondary">
            <a href="/">See how it works</a>
          </Button>
        </div>
        <p className="mt-8 text-sm leading-relaxed text-quiet print:mt-0">
          Answers can be wrong. The numbers show the lines they rest on. The files themselves are
          not shared, and neither is anything written after this copy was made.
        </p>
      </footer>
    </>
  );
}

function Message({ message, turn }: { message: SharedMessage; turn: number }) {
  if (message.role === "user") return <div className={QUESTION}>{message.text}</div>;
  const { sources } = message;
  const card = (source: SharedSource) => `source-${turn}-${source.number}`;
  return (
    <article>
      <AnswerText
        text={message.text}
        citations={sources.map(({ number }) => ({ id: `S${number}`, number }))}
      >
        {(id, children) => {
          const source = sources.find(({ number }) => `S${number}` === id);
          if (!source) return children;
          return (
            <button
              type="button"
              popoverTarget={card(source)}
              aria-label={`Source ${source.number}: ${source.document_name}, ${citationPlace(source)}`}
              className={cn(CHIP, "hover:bg-on-yellow hover:text-yellow")}
            >
              {children}
            </button>
          );
        }}
      </AnswerText>
      {sources.length > 0 && (
        <ul className="mt-4 grid gap-1" aria-label="Sources">
          {sources.map((source) => (
            <li key={source.number}>
              <button
                type="button"
                popoverTarget={card(source)}
                className="-ml-2 flex max-w-full items-baseline gap-2.5 rounded-sm px-2 py-1 text-left text-sm transition-colors duration-150 hover:bg-ink/5"
              >
                <span className="text-quiet tabular-nums">{source.number}</span>
                <span className="min-w-0">
                  <span className="font-medium break-words text-ink">{source.document_name}</span>{" "}
                  <span className="text-quiet">{citationPlace(source)}</span>
                </span>
              </button>
              <SourceCard id={card(source)} source={source} />
            </li>
          ))}
        </ul>
      )}
      {sources.some((source) => source.weak) && (
        <p className="mt-3 flex max-w-prose items-start gap-2 text-sm">
          <CircleDashed
            className="mt-0.5 -ml-1 size-4 shrink-0 text-quiet"
            strokeWidth={1.5}
            aria-hidden
          />
          This answer rests on one passage that matches only loosely.
        </p>
      )}
    </article>
  );
}

/** The quoted line. The browser opens and closes it by itself, so it works without scripts. */
function SourceCard({ id, source }: { id: string; source: SharedSource }) {
  return (
    <div
      id={id}
      popover="auto"
      role="dialog"
      aria-label={`Source ${source.number}`}
      className="source-card rounded-md border border-hairline bg-canvas p-5 text-body shadow-lg"
    >
      {/* On paper the card stands right under the same words. */}
      <p className="text-sm print:hidden">
        <span className="font-medium break-words text-ink">{source.document_name}</span>{" "}
        <span className="text-quiet">{citationPlace(source)}</span>
      </p>
      {source.quotes.length === 0 && (
        <p className="mt-3 text-sm">
          The answer sums up a passage of this file, so there is no single line to show.
        </p>
      )}
      {source.quotes.map((quote) => (
        <blockquote
          key={quote}
          className="mt-3 font-file text-[17px] leading-[1.65] break-words whitespace-pre-line text-ink"
        >
          <mark className="highlight">{quote}</mark>
        </blockquote>
      ))}
    </div>
  );
}
