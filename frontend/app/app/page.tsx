"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Composer } from "@/components/app/composer";
import { SampleFiles, UploadZone } from "@/components/app/uploads";
import { textLink } from "@/components/auth-form";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { holdFirstQuestion } from "@/lib/chat";
import { suggestions } from "@/lib/files";
import { keys, useAction, useFiles } from "@/lib/queries";
import type { ThreadSummary } from "@/lib/types";

export default function NewChatPage() {
  const router = useRouter();
  const file = useSearchParams().get("file");
  const { data: files, error } = useFiles();
  const [text, setText] = useState("");
  const [scope, setScope] = useState<string[]>(file ? [file] : []);
  const [added, setAdded] = useState<string[]>([]);
  const start = useAction(
    async (question: string) => {
      const thread = await api<ThreadSummary>("/threads", {
        method: "POST",
        body: { title: question, document_ids: scope },
      });
      holdFirstQuestion(thread.id, question);
      router.push(`/app/chat/${thread.id}`);
    },
    { refresh: [keys.threads] },
  );

  const inScope = files?.filter((item) => !scope.length || scope.includes(item.id)) ?? [];
  const ready = inScope.filter((item) => item.status === "ready");

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-5 py-10 sm:px-8">
        {error && (
          <p role="alert" className="text-danger">
            {error.message}
          </p>
        )}
        {!files && !error && <Skeleton className="h-40" />}
        {files?.length === 0 && (
          <>
            <h1 className="text-display-md">Add a file to ask about</h1>
            <p className="mt-2 mb-8 leading-relaxed">
              Answers come only from your files, so there is nothing to ask yet.
            </p>
            <UploadZone />
            <div className="mt-8">
              <SampleFiles />
            </div>
          </>
        )}
        {files && files.length > 0 && (
          <>
            <h1 className="mb-6 text-display-md">What do you want to find?</h1>
            <Composer
              text={text}
              onText={setText}
              scope={scope}
              onScope={setScope}
              added={added}
              onAdded={setAdded}
              onSend={(question) => start.mutate(question)}
              busy={start.isPending || start.isSuccess}
            />
            {ready.length > 0 ? (
              <ul className="mt-8 border-t border-hairline">
                {suggestions(ready.map((item) => item.name)).map((question) => (
                  <li key={question} className="border-b border-hairline">
                    <button
                      type="button"
                      disabled={start.isPending || start.isSuccess}
                      onClick={() => start.mutate(question)}
                      className="w-full px-1 py-3 text-left text-ink transition-colors duration-150 hover:bg-ink/4"
                    >
                      {question}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-8 text-center">
                Your files aren’t ready yet. See how they’re doing in{" "}
                <Link href="/app/files" className={textLink}>
                  Files
                </Link>
                .
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
