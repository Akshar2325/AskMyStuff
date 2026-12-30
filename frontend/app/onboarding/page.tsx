"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Gate } from "@/components/app/gate";
import { SampleFiles, StatusBadge, UploadZone } from "@/components/app/uploads";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { keys, useAction, useFiles, useUploading } from "@/lib/queries";
import type { Account } from "@/lib/types";

export default function OnboardingPage() {
  return <Gate>{(account) => <Onboarding account={account} />}</Gate>;
}

function Onboarding({ account }: { account: Account }) {
  const [step, setStep] = useState<"rules" | "upload">("rules");
  const router = useRouter();
  const client = useQueryClient();
  const finish = useAction(async () => {
    const updated = await api<Account>("/account", { method: "PATCH", body: { onboarded: true } });
    client.setQueryData(keys.account, updated);
    router.push("/app");
  });

  return (
    <div className="flex min-h-dvh flex-col px-5 py-6 sm:px-10">
      <div className="flex items-center justify-between">
        <Logo />
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <Button variant="ghost" onClick={() => finish.mutate()} disabled={finish.isPending}>
            Skip
          </Button>
        </div>
      </div>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center py-12">
        {step === "rules" ? (
          <Rules account={account} onNext={() => setStep("upload")} />
        ) : (
          <FirstFile onDone={() => finish.mutate()} busy={finish.isPending} />
        )}
      </main>
    </div>
  );
}

function Rules({ account, onNext }: { account: Account; onNext: () => void }) {
  const rules = [
    {
      title: "Answers come only from your files",
      text: "If they don’t cover something, you’ll be told so instead of getting a guess.",
    },
    {
      title: "Every claim has a source",
      text: "Select a yellow number to see the exact sentence, highlighted in its page.",
    },
    {
      title: "Know where your text goes",
      text:
        account.ai_mode === "offline"
          ? "This server has no AI key, so nothing leaves it. Answers are quoted straight from your files."
          : "Passages are sent to Google Gemini. On its free tier Google can use them to improve its products, so don’t upload private or client documents.",
    },
  ];
  return (
    <>
      <h1 className="text-display-xl">Three things to know first</h1>
      <ul className="mt-10 border-t border-hairline">
        {rules.map((rule) => (
          <li
            key={rule.title}
            className="grid gap-1 border-b border-hairline py-6 sm:grid-cols-2 sm:gap-8"
          >
            <h2 className="text-title-sm">{rule.title}</h2>
            <p className="leading-relaxed">{rule.text}</p>
          </li>
        ))}
      </ul>
      <Button size="lg" className="mt-10 self-start" onClick={onNext}>
        Add your first file
      </Button>
    </>
  );
}

function FirstFile({ onDone, busy }: { onDone: () => void; busy: boolean }) {
  const { data: files = [] } = useFiles();
  const uploading = useUploading();
  const ready = files.some((file) => file.status === "ready");
  const started = files.length > 0 || uploading.length > 0;
  return (
    <>
      <h1 className="text-display-xl">Add your first file</h1>
      <p className="mt-4 mb-8 text-lg">You can add more at any time.</p>
      <UploadZone compact={started} />
      {started && (
        <ul className="mt-6 divide-y divide-hairline border-y border-hairline">
          {uploading.map((name, index) => (
            <li key={`${name}-${index}`} className="flex items-center justify-between gap-4 py-4">
              <span className="truncate text-ink">{name}</span>
              <StatusBadge status="uploading" />
            </li>
          ))}
          {files.map((file) => (
            <li key={file.id} className="flex items-center justify-between gap-4 py-4">
              <span className="min-w-0">
                <span className="block truncate text-ink">{file.name}</span>
                {file.error && <span className="block text-sm text-danger">{file.error}</span>}
              </span>
              <StatusBadge status={file.status} />
            </li>
          ))}
        </ul>
      )}
      <div className="mt-8">
        <SampleFiles />
      </div>
      {started && (
        <Button size="lg" className="mt-10 self-start" disabled={!ready || busy} onClick={onDone}>
          {ready ? "Start asking" : "Preparing your file"}
        </Button>
      )}
    </>
  );
}
