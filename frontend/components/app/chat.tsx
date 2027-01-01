"use client";

import { useChat } from "@ai-sdk/react";
import { useQueryClient } from "@tanstack/react-query";
import { DefaultChatTransport } from "ai";
import { Download, Folder, Printer, Share } from "lucide-react";
import { useTranslations } from "next-intl";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Link } from "@/i18n/navigation";
import { api, ApiError, errorFrom } from "@/lib/api";
import { useAnswerLength } from "@/lib/answer-length";
import { useErrorText } from "@/lib/api-text";
import { useChatModel } from "@/lib/chat-model";
import { answerOf, RECENT_MESSAGES, takeFirstQuestion, textOf } from "@/lib/chat";
import { flyBack, flyToPanel } from "@/lib/paper-plane";
import { keys, useProjects, useThreads, useUpload } from "@/lib/queries";
import type { ChatMessage, Citation, Thread } from "@/lib/types";
import { Composer } from "./composer";
import { EditableQuestion } from "./edit-question";
import { AssistantMessage, Failed, FollowUps, Reading, Summarized, UserMessage } from "./message";
import { PassagePanel, sourcePanel, type OpenPassage } from "./passage-panel";
import { ShareChat } from "./share-chat";

/** The API explains a refused request (limits, deleted chat) in a JSON body. */
async function fetchChat(input: RequestInfo | URL, init?: RequestInit) {
  const response = await fetch(input, init);
  if (!response.ok) throw errorFrom(response.status, await response.text());
  return response;
}

const RECONNECTS = 5;
const questions = (messages: ChatMessage[]) => messages.filter(({ role }) => role === "user");

export function Chat({ thread }: { thread: Thread }) {
  const t = useTranslations("chat");
  const common = useTranslations("common");
  const errorText = useErrorText();
  const client = useQueryClient();
  const upload = useUpload(thread.project_id);
  const { model } = useChatModel();
  const { length } = useAnswerLength();
  const [text, setText] = useState("");
  const [scope, setScope] = useState(thread.document_ids);
  const [added, setAdded] = useState<string[]>([]);
  const [open, setOpen] = useState<OpenPassage | null>(null);
  const [closing, setClosing] = useState(false);
  const pressed = useRef<HTMLElement | null>(null);
  const [reconnecting, setReconnecting] = useState(() => thread.messages.at(-1)?.role === "user");
  const [stopping, setStopping] = useState(false);
  /** The server has the question that is being answered. */
  const [stored, setStored] = useState(reconnecting);
  const dropped = useRef(false);
  /** The last question while it is being changed, and the chat as it was before that was sent. */
  const [draft, setDraft] = useState<string | null>(null);
  const beforeEdit = useRef<ChatMessage[] | null>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport<ChatMessage>({
        api: "/api/v1/chat",
        fetch: fetchChat,
        // The server has the history, so only the new question is sent.
        prepareSendMessagesRequest: ({ messages, trigger, body }) => ({
          body: {
            thread_id: thread.id,
            trigger,
            text: trigger === "submit-message" ? textOf(messages.at(-1)!) : "",
            ...body, // an edit has its own trigger
          },
        }),
      }),
    [thread.id],
  );
  const {
    messages,
    setMessages,
    sendMessage,
    regenerate,
    resumeStream,
    stop,
    status,
    error,
    clearError,
  } = useChat<ChatMessage>({
    id: thread.id,
    messages: thread.messages,
    transport,
    onFinish: ({ message, isAbort, isDisconnect, isError }) => {
      void client.invalidateQueries({ queryKey: keys.threads });
      void client.invalidateQueries({ queryKey: keys.usage });
      // Every full answer ends with its checked version. Without it, the connection was cut.
      if (isDisconnect || (!isAbort && !isError && !answerOf(message))) {
        setStored(true);
        setReconnecting(true);
      }
      dropped.current = isDisconnect;
    },
  });
  const busy = reconnecting || stopping || status === "submitted" || status === "streaming";

  const send = useCallback(
    (question: string) => {
      clearError();
      setStored(false);
      setText("");
      setAdded([]);
      setDraft(null);
      beforeEdit.current = null;
      sendMessage({ text: question }, { body: { document_ids: scope, model, length } });
    },
    [clearError, length, model, scope, sendMessage],
  );

  // The project or home page hands off a new chat's first question. Wait until React's
  // development double mount is over before consuming it.
  useEffect(() => {
    const timer = setTimeout(() => {
      const question = takeFirstQuestion(thread.id);
      if (question)
        sendMessage(
          { text: question },
          { body: { document_ids: thread.document_ids, model, length } },
        );
    });
    return () => clearTimeout(timer);
  }, [length, model, sendMessage, thread.id, thread.document_ids]);

  // The server keeps writing when someone leaves or the connection drops. Follow that answer
  // again from its start, then show what was saved.
  useEffect(() => {
    if (!reconnecting) return;
    let mounted = true;
    const catchUp = async () => {
      let saved: Thread | null = null;
      for (let attempt = 0; attempt < RECONNECTS; attempt++) {
        if (attempt) await new Promise((resolve) => setTimeout(resolve, 2000));
        if (!mounted) return;
        dropped.current = false;
        await resumeStream();
        saved = await api<Thread>(`/threads/${thread.id}`).catch(() => null);
        if (saved && !dropped.current) break;
      }
      if (!mounted) return;
      if (saved) {
        const { messages } = saved;
        setMessages((current) => {
          // The connection broke before the question arrived, so put it back in the box.
          const asked = questions(current);
          const saved = questions(messages);
          if (asked.length > saved.length) setText((typed) => typed || textOf(asked.at(-1)!));
          else if (beforeEdit.current && textOf(asked.at(-1)!) !== textOf(saved.at(-1)!))
            setDraft(textOf(asked.at(-1)!));
          return messages;
        });
      }
      setReconnecting(false);
      void client.invalidateQueries({ queryKey: keys.threads });
    };
    // Wait until React's development double mount is over.
    const timer = setTimeout(catchUp);
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [client, reconnecting, resumeStream, setMessages, thread.id]);

  // A new question that was refused is not stored, so put it back in the box. After a refused
  // change the chat is as it was, and the new words are still in the open question.
  const refused = error instanceof ApiError && !stored;
  useEffect(() => {
    if (!refused) return;
    setMessages((current) => {
      const last = current.at(-1);
      if (last?.role !== "user") return current;
      if (beforeEdit.current) {
        setDraft(textOf(last));
        return beforeEdit.current;
      }
      setText((typed) => typed || textOf(last));
      return current.slice(0, -1);
    });
  }, [refused, setMessages]);

  const onStop = async () => {
    if (stopping) return;
    setStopping(true);
    try {
      await api(`/chat/${thread.id}/stop`, { method: "POST" });
      await stop();
      const saved = await api<Thread>(`/threads/${thread.id}`);
      setMessages(saved.messages);
    } catch (error) {
      toast.error(errorText(error as Error));
    } finally {
      setStopping(false);
    }
  };

  const addFiles = (ids: string[]) => {
    setAdded(ids);
    if (scope.length) setScope([...new Set([...scope, ...ids])]);
  };
  const { getRootProps, isDragActive } = useDropzone({
    noClick: true,
    noKeyboard: true,
    onDrop: async (files) => {
      const done = await upload(files);
      addFiles([...added, ...done.map((file) => file.id)]);
    },
  });

  const openCitation = useCallback((citations: Citation[], id: string, from: HTMLElement) => {
    pressed.current = from;
    flyToPanel(from, sourcePanel);
    setClosing(false);
    setOpen({ citations, index: citations.findIndex((citation) => citation.id === id) });
  }, []);
  const closeSource = () => {
    if (!open || closing) return;
    flyBack(sourcePanel()!, open.citations[open.index].chunk_id, pressed.current);
    setClosing(true);
  };
  const sourceClosed = useCallback(() => {
    setClosing(false);
    setOpen(null);
  }, []);
  const again = useCallback(() => {
    clearError();
    setStored(true);
    setOpen(null);
    regenerate({ body: { document_ids: scope, model, length } });
  }, [clearError, length, model, regenerate, scope]);

  const edit = (question: string) => {
    const old = messages.findLast(({ role }) => role === "user")!;
    clearError();
    setStored(false);
    setOpen(null);
    setDraft(null);
    beforeEdit.current = messages;
    sendMessage(
      { text: question, messageId: old.id },
      {
        body: {
          trigger: "edit-message",
          before: textOf(old),
          document_ids: scope,
          model,
          length,
        },
      },
    );
  };

  const scroller = useStickToBottom(messages);
  const last = messages.at(-1);
  const lastQuestion = busy ? null : messages.findLast(({ role }) => role === "user");
  const answer = last?.role === "assistant" && !busy && !error ? answerOf(last) : null;
  // The list knows a title that was changed after this chat was opened.
  const { data: threads } = useThreads();
  const title = threads?.find((item) => item.id === thread.id)?.title ?? thread.title;

  return (
    <div className="group/row relative flex h-full overflow-hidden print:block print:overflow-visible print:h-auto print:[print-color-adjust:exact]">
      <div
        {...getRootProps()}
        className="relative flex min-w-0 flex-1 flex-col group-has-data-full/row:invisible"
      >
        {isDragActive && (
          <div className="absolute inset-3 z-20 grid place-items-center rounded-lg border border-ink bg-yellow text-title-lg text-on-yellow">
            {t("drop")}
          </div>
        )}
        <ChatBar thread={thread} title={title} empty={messages.length === 0}>
          <ShareChat threadId={thread.id} messages={messages} busy={busy} />
        </ChatBar>
        {/* Room for the scrollbar on both sides keeps the answers in line with the question box. */}
        <div
          ref={scroller}
          className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable_both-edges] print:overflow-visible"
        >
          <div className="mx-auto grid max-w-3xl grid-cols-1 gap-10 px-5 py-10 sm:px-8" role="log">
            <h1 className="sr-only print:not-sr-only print:text-title-lg">{title}</h1>
            {messages.map((message, index) => (
              <Fragment key={message.id}>
                {index > 0 && index === messages.length - RECENT_MESSAGES && <Summarized />}
                {message === lastQuestion ? (
                  <EditableQuestion
                    text={textOf(message)}
                    draft={draft}
                    onDraft={setDraft}
                    onSend={edit}
                  />
                ) : message.role === "user" ? (
                  <UserMessage message={message} />
                ) : (
                  <AssistantMessage
                    message={message}
                    live={busy && message === last}
                    openChunk={open && !closing ? open.citations[open.index].chunk_id : null}
                    onOpen={openCitation}
                    onRegenerate={message === last && !busy ? again : undefined}
                  />
                )}
              </Fragment>
            ))}
            {answer && answer.citations.length > 0 && (
              <FollowUps
                key={answer.messageId}
                threadId={thread.id}
                messageId={answer.messageId}
                onAsk={send}
              />
            )}
            {busy && last?.role === "user" && <Reading />}
            {!busy && !error && last?.role === "user" && (
              <Button variant="secondary" size="sm" className="justify-self-start" onClick={again}>
                {common("tryAgain")}
              </Button>
            )}
            {error && !reconnecting && (
              <Failed text={errorText(error)} onRetry={refused ? undefined : again} />
            )}
          </div>
        </div>
        <div className="mx-auto w-full max-w-3xl px-3 pb-3 sm:px-8 print:hidden">
          <Composer
            text={text}
            onText={setText}
            scope={scope}
            onScope={setScope}
            added={added}
            onAdded={addFiles}
            onSend={send}
            busy={busy}
            onStop={onStop}
            projectId={thread.project_id}
          />
        </div>
      </div>
      {open && (
        <PassagePanel
          open={open}
          closing={closing}
          onMove={(index) => setOpen({ ...open, index })}
          onClose={closeSource}
          onClosed={sourceClosed}
        />
      )}
    </div>
  );
}

/** The title, the project the chat belongs to, and ways to take the chat along. */
function ChatBar({
  thread,
  title,
  empty,
  children,
}: {
  thread: Thread;
  title: string;
  empty: boolean;
  children: React.ReactNode;
}) {
  const t = useTranslations("chat");
  const { data: projects } = useProjects();
  const project = projects?.find((item) => item.id === thread.project_id);
  return (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b border-hairline pr-2 pl-5 text-sm sm:pl-8 print:hidden">
      {thread.project_id && (
        <>
          <Folder className="size-4 shrink-0 text-quiet" strokeWidth={1.5} aria-hidden />
          <Link
            href={`/app/projects/${thread.project_id}`}
            className="max-w-[40%] truncate font-medium text-ink underline-offset-4 hover:underline"
          >
            {project?.name ?? t("project")}
          </Link>
          <span className="text-quiet" aria-hidden>
            /
          </span>
        </>
      )}
      <span className="min-w-0 flex-1 truncate text-quiet">{title}</span>
      {!empty && children}
      {!empty && (
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="sm">
              <Share strokeWidth={1.5} />
              {t("export")}
            </Button>
          </MenuTrigger>
          <MenuContent align="end">
            {/* Printing waits until the menu is gone, or it would be on the paper. */}
            <MenuItem onSelect={() => setTimeout(() => printLight(title), 200)}>
              <Printer strokeWidth={1.5} />
              {t("print")}
            </MenuItem>
            <MenuItem asChild>
              <a href={`/api/v1/threads/${thread.id}/export`} download>
                <Download strokeWidth={1.5} />
                {t("markdown")}
              </a>
            </MenuItem>
          </MenuContent>
        </Menu>
      )}
    </div>
  );
}

/** Paper is white, so print in the light theme. The browser names the PDF after the page title. */
function printLight(title: string) {
  const root = document.documentElement;
  const before = { theme: root.dataset.theme, title: document.title };
  root.dataset.theme = "light";
  document.title = title;
  window.print();
  root.dataset.theme = before.theme;
  document.title = before.title;
}

/** Follow the answer as it grows, unless the reader has scrolled up. */
function useStickToBottom(messages: ChatMessage[]) {
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useEffect(() => {
    const element = scroller.current!;
    const onScroll = () => {
      following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => element.removeEventListener("scroll", onScroll);
  }, []);
  const last = messages.at(-1);
  useEffect(() => {
    const element = scroller.current!;
    if (following.current || last?.role === "user") element.scrollTop = element.scrollHeight;
  }, [last]);
  return scroller;
}
