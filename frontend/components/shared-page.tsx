/* These pages send no referrer, and a browser then hides where a request comes from. The API refuses
   such requests, so going from here into the app has to load a new page: the links here are <a>, never <Link>. */
import { CircleDashed } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { AnswerText, CHIP, QUESTION } from "@/components/answer-text";
import { LanguageMenu } from "@/components/language-switcher";
import { Mark } from "@/components/logo";
import { ShownName } from "@/components/shown-name";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { answerText } from "@/lib/api-text";
import { citationPlace, SHOWN_SOURCES } from "@/lib/citations";
import { NAME, SITE_URL } from "@/lib/content";
import type { SharedChat, SharedMessage, SharedSource, ShareLook } from "@/lib/types";
import { cn } from "@/lib/utils";

// Its links are <a> and not <Link>: a page under /share sends no referrer, and the app would keep that.
/* eslint-disable @next/next/no-html-link-for-pages */

/** The frame of everything under /share. Drawn on the server, and readable without scripts. */
export function SharedPage({
  domain,
  look,
  children,
}: {
  /** Set when the page is on someone's own domain. It then carries their name, and ends with ours. */
  domain?: string | null;
  look?: ShareLook;
  children: React.ReactNode;
}) {
  return (
    <div
      className="mx-auto flex min-h-dvh max-w-3xl flex-col px-5 sm:px-8"
      style={look && ({ "--color-yellow": `var(--pen-${look.accent})` } as React.CSSProperties)}
    >
      <header className="flex h-16 shrink-0 items-center justify-between gap-4 print:hidden">
        {domain ? (
          <ShownName look={look} domain={domain} />
        ) : (
          <a href="/" className="inline-flex items-center gap-2 text-base font-medium text-ink">
            <Mark />
            {NAME}
          </a>
        )}
        <div className="flex shrink-0 items-center gap-1">
          <LanguageMenu crowded={!!domain} />
          <ThemeToggle />
        </div>
      </header>
      {children}
      {domain && <MadeWith />}
    </div>
  );
}

/** At the end of every page on someone else's domain. */
function MadeWith() {
  const t = useTranslations("sharedChat");
  return (
    <p className="border-t border-hairline py-6 text-sm text-quiet">
      <a
        href={`${SITE_URL}/`}
        style={{ "--color-yellow": "var(--pen-yellow)" } as React.CSSProperties}
        className="inline-flex items-center gap-1.5 underline-offset-4 hover:text-ink hover:underline"
      >
        {t.rich("madeWith", {
          name: () => (
            <span className="inline-flex items-center gap-1.5 font-medium text-ink">
              <Mark className="h-5 w-4" />
              {NAME}
            </span>
          ),
        })}
      </a>
    </p>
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

export function SharedConversation({
  chat,
  home = "/",
}: {
  chat: SharedChat;
  /** The first page of AskMyStuff, which is on another domain than this page may be. */
  home?: string;
}) {
  const t = useTranslations("sharedChat");
  const format = useFormatter();
  return (
    <>
      <main className="pt-10 sm:pt-14">
        <h1 className="text-display-md break-words">{chat.title}</h1>
        <p className="mt-3 flex flex-wrap gap-x-2 text-sm text-quiet">
          <span>{t("by")}</span>
          <span aria-hidden className="hidden sm:inline">
            ·
          </span>
          <time dateTime={chat.shared_at}>
            {format.dateTime(new Date(chat.shared_at), { dateStyle: "long", timeZone: "UTC" })}
          </time>
        </p>
        <div className="mt-8 grid grid-cols-1 gap-10 border-t border-hairline pt-10">
          {chat.messages.map((message, index) => (
            <Message key={index} message={message} turn={index} />
          ))}
        </div>
      </main>
      <footer className={cn("mt-16 border-t border-hairline pt-8", chat.look ? "pb-8" : "pb-16")}>
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-5 print:hidden">
          <div className="max-w-sm">
            <h2 className="text-title-sm">{t("ownTitle")}</h2>
            <p className="mt-1 text-sm leading-relaxed">{t("ownText")}</p>
          </div>
          <Button asChild variant="secondary">
            <a href={home}>{t("seeHow")}</a>
          </Button>
        </div>
        <p className="mt-8 text-sm leading-relaxed text-quiet print:mt-0">{t("note")}</p>
      </footer>
    </>
  );
}

function Message({ message, turn }: { message: SharedMessage; turn: number }) {
  const words = useTranslations();
  const t = useTranslations("chat.source");
  if (message.role === "user") return <div className={QUESTION}>{message.text}</div>;
  const { sources } = message;
  const card = (source: SharedSource) => `source-${turn}-${source.number}`;
  return (
    <article>
      <AnswerText
        text={answerText(words, message.text)}
        citations={sources.map(({ number }) => ({ id: `S${number}`, number }))}
      >
        {(id, children) => {
          const source = sources.find(({ number }) => `S${number}` === id);
          if (!source) return children;
          return (
            <button
              type="button"
              popoverTarget={card(source)}
              aria-label={t("open", {
                number: source.number,
                file: source.document_name,
                place: citationPlace(t, source),
              })}
              className={cn(CHIP, "hover:bg-on-yellow hover:text-yellow")}
            >
              {children}
            </button>
          );
        }}
      </AnswerText>
      {sources.length > 0 && (
        <ul className="few-sources mt-4 grid gap-1" aria-label={t("list")}>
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
                  <span className="text-quiet">{citationPlace(t, source)}</span>
                </span>
              </button>
              <SourceCard id={card(source)} source={source} />
            </li>
          ))}
        </ul>
      )}
      {sources.length > SHOWN_SOURCES + 1 && (
        <details className="mt-3 open:hidden print:hidden">
          <Button asChild variant="secondary" size="sm">
            <summary>{t("all", { count: sources.length })}</summary>
          </Button>
        </details>
      )}
      {sources.some((source) => source.weak) && (
        <p className="mt-3 flex max-w-prose items-start gap-2 text-sm">
          <CircleDashed
            className="mt-0.5 -ml-1 size-4 shrink-0 text-quiet"
            strokeWidth={1.5}
            aria-hidden
          />
          {words("sharedChat.weak")}
        </p>
      )}
    </article>
  );
}

/** The quoted line. The browser opens and closes it by itself, so it works without scripts. */
function SourceCard({ id, source }: { id: string; source: SharedSource }) {
  const t = useTranslations("chat.source");
  const page = useTranslations("sharedChat");
  return (
    <div
      id={id}
      popover="auto"
      role="dialog"
      aria-label={t("number", { number: source.number })}
      className="source-card rounded-md border border-hairline bg-canvas p-5 text-body shadow-lg"
    >
      {/* On paper the card stands right under the same words. */}
      <p className="text-sm print:hidden">
        <span className="font-medium break-words text-ink">{source.document_name}</span>{" "}
        <span className="text-quiet">{citationPlace(t, source)}</span>
      </p>
      {source.quotes.length === 0 && <p className="mt-3 text-sm">{page("noLine")}</p>}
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
