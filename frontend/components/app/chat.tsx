"use client";

import { useChat } from "@ai-sdk/react";
import { useQueryClient } from "@tanstack/react-query";
import { DefaultChatTransport } from "ai";
import { Folder } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, ApiError, errorFrom } from "@/lib/api";
import { answerOf, takeFirstQuestion, textOf } from "@/lib/chat";
import { keys, useProjects, useUpload } from "@/lib/queries";
import type { ChatMessage, Citation, Thread } from "@/lib/types";
import { Composer } from "./composer";
import { AssistantMessage, Reading, UserMessage } from "./message";
import { PassagePanel, type OpenPassage } from "./passage-panel";

/** The API explains a refused request (limits, deleted chat) in a JSON body. */
async function fetchChat(input: RequestInfo | URL, init?: RequestInit) {
  const response = await fetch(input, init);
  if (!response.ok) throw errorFrom(response.status, await response.text());
  return response;
}

const RECONNECTS = 5;
const questions = (messages: ChatMessage[]) => messages.filter(({ role }) => role === "user");

export function Chat({ thread }: { thread: Thread }) {
  const client = useQueryClient();
  const upload = useUpload(thread.project_id);
  const [text, setText] = useState("");
  const [scope, setScope] = useState(thread.document_ids);
  const [added, setAdded] = useState<string[]>([]);
  const [open, setOpen] = useState<OpenPassage | null>(null);
  const [reconnecting, setReconnecting] = useState(() => thread.messages.at(-1)?.role === "user");
  const [stopping, setStopping] = useState(false);
  /** The server has the question that is being answered. */
  const [stored, setStored] = useState(reconnecting);
  const dropped = useRef(false);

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
            ...body,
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
      sendMessage({ text: question }, { body: { document_ids: scope } });
    },
    [clearError, scope, sendMessage],
  );

  // The project or home page hands off a new chat's first question. Wait until React's
  // development double mount is over before consuming it.
  useEffect(() => {
    const timer = setTimeout(() => {
      const question = takeFirstQuestion(thread.id);
      if (question)
        sendMessage({ text: question }, { body: { document_ids: thread.document_ids } });
    });
    return () => clearTimeout(timer);
  }, [sendMessage, thread.id, thread.document_ids]);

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
          if (asked.length > questions(messages).length)
            setText((typed) => typed || textOf(asked.at(-1)!));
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

  // A new question that was refused is not stored, so put it back in the box.
  const refused = error instanceof ApiError && !stored;
  useEffect(() => {
    if (!refused) return;
    setMessages((current) => {
      const last = current.at(-1);
      if (last?.role !== "user") return current;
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
      toast.error((error as Error).message);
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

  const openCitation = useCallback((citations: Citation[], id: string) => {
    setOpen({ citations, index: citations.findIndex((citation) => citation.id === id) });
  }, []);
  const again = useCallback(() => {
    clearError();
    setStored(true);
    setOpen(null);
    regenerate({ body: { document_ids: scope } });
  }, [clearError, regenerate, scope]);

  const scroller = useStickToBottom(messages);
  const last = messages.at(-1);

  return (
    <div className="flex h-full">
      <div {...getRootProps()} className="relative flex min-w-0 flex-1 flex-col">
        {isDragActive && (
          <div className="absolute inset-3 z-20 grid place-items-center rounded-lg border border-ink bg-yellow text-title-lg text-on-yellow">
            Drop to add to this chat
          </div>
        )}
        {thread.project_id && <ProjectBar id={thread.project_id} title={thread.title} />}
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto grid max-w-3xl grid-cols-1 gap-10 px-5 py-10 sm:px-8" role="log">
            <h1 className="sr-only">{thread.title}</h1>
            {messages.map((message) =>
              message.role === "user" ? (
                <UserMessage key={message.id} message={message} />
              ) : (
                <AssistantMessage
                  key={message.id}
                  message={message}
                  live={busy && message === last}
                  openChunk={open ? open.citations[open.index].chunk_id : null}
                  onOpen={openCitation}
                  onRegenerate={message === last && !busy ? again : undefined}
                />
              ),
            )}
            {busy && last?.role === "user" && <Reading />}
            {!busy && !error && last?.role === "user" && (
              <Button variant="secondary" size="sm" className="justify-self-start" onClick={again}>
                Try again
              </Button>
            )}
            {error && !reconnecting && (
              <div
                role="alert"
                className="flex items-center gap-4 rounded-md bg-cream p-4 text-ink"
              >
                <p className="flex-1">{error.message}</p>
                {!refused && (
                  <Button variant="secondary" size="sm" onClick={again}>
                    Try again
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="mx-auto w-full max-w-3xl px-3 pb-3 sm:px-8">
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
          onMove={(index) => setOpen({ ...open, index })}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

/** Says which project the chat belongs to, because it can only use the files of that project. */
function ProjectBar({ id, title }: { id: string; title: string }) {
  const { data: projects } = useProjects();
  const project = projects?.find((item) => item.id === id);
  return (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b border-hairline px-5 text-sm sm:px-8">
      <Folder className="size-4 shrink-0 text-quiet" strokeWidth={1.5} aria-hidden />
      <Link
        href={`/app/projects/${id}`}
        className="shrink-0 font-medium text-ink underline-offset-4 hover:underline"
      >
        {project?.name ?? "Project"}
      </Link>
      <span className="text-quiet" aria-hidden>
        /
      </span>
      <span className="truncate text-quiet">{title}</span>
    </div>
  );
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
