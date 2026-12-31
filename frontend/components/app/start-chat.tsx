"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { textLink } from "@/components/auth-form";
import { Link, useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { holdFirstQuestion } from "@/lib/chat";
import { suggestions } from "@/lib/files";
import { keys, useAction } from "@/lib/queries";
import type { StoredFile, ThreadSummary } from "@/lib/types";
import { CompareFiles } from "./compare-files";
import { Composer } from "./composer";

/** The question box that opens a new chat, with a few questions to begin with. */
export function StartChat({
  files,
  file,
  projectId = null,
}: {
  files: StoredFile[];
  /** Ask about this file only. */
  file: string | null;
  projectId?: string | null;
}) {
  const t = useTranslations("chat");
  const suggest = useTranslations("chat.suggest");
  const router = useRouter();
  const [text, setText] = useState("");
  const [scope, setScope] = useState<string[]>(file ? [file] : []);
  const [added, setAdded] = useState<string[]>([]);
  const start = useAction(
    async ({ question, ids }: { question: string; ids: string[] }) => {
      const thread = await api<ThreadSummary>("/threads", {
        method: "POST",
        body: { title: question, document_ids: ids, project_id: projectId },
      });
      holdFirstQuestion(thread.id, question);
      router.push(`/app/chat/${thread.id}`);
    },
    { refresh: [keys.threads, keys.projects] },
  );
  const busy = start.isPending || start.isSuccess;
  const ready = files.filter(
    (item) => item.status === "ready" && (!scope.length || scope.includes(item.id)),
  );

  return (
    <>
      <Composer
        text={text}
        onText={setText}
        scope={scope}
        onScope={setScope}
        added={added}
        onAdded={setAdded}
        onSend={(question) => start.mutate({ question, ids: scope })}
        busy={busy}
        projectId={projectId}
      />
      {ready.length > 1 && (
        <div className="mt-6">
          <CompareFiles
            files={ready}
            busy={busy}
            onCompare={(question, ids) => start.mutate({ question, ids })}
          />
        </div>
      )}
      {ready.length > 0 ? (
        <ul className="stagger mt-8 border-t border-hairline">
          {suggestions(
            suggest,
            ready.map((item) => item.name),
          ).map((question) => (
            <li key={question} className="border-b border-hairline">
              <button
                type="button"
                disabled={busy}
                onClick={() => start.mutate({ question, ids: scope })}
                className="w-full px-1 py-3 text-left text-ink"
              >
                <span className="hover-highlight box-decoration-clone">{question}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        files.length > 0 && (
          <p className="mt-8 text-center">
            {t.rich("notReady", {
              link: (text) => (
                <Link href="/app/files" className={textLink}>
                  {text}
                </Link>
              ),
            })}
          </p>
        )
      )}
    </>
  );
}
