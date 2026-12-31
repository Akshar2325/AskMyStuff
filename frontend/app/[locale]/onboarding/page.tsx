"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Gate } from "@/components/app/gate";
import { SampleFiles, StatusBadge, UploadZone } from "@/components/app/uploads";
import { LanguageMenu } from "@/components/language-switcher";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { savedText } from "@/lib/api-text";
import { takeFirstPage } from "@/lib/first-page";
import { keys, useAction, useFiles, useUploading } from "@/lib/queries";
import type { Account } from "@/lib/types";

export default function OnboardingPage() {
  return <Gate>{(account) => <Onboarding account={account} />}</Gate>;
}

function Onboarding({ account }: { account: Account }) {
  const t = useTranslations("onboarding");
  const [step, setStep] = useState<"rules" | "upload">("rules");
  const router = useRouter();
  const client = useQueryClient();
  const finish = useAction(async () => {
    const updated = await api<Account>("/account", { method: "PATCH", body: { onboarded: true } });
    client.setQueryData(keys.account, updated);
    router.push(takeFirstPage());
  });

  return (
    <div className="flex min-h-dvh flex-col px-5 py-6 sm:px-10">
      <div className="flex items-center justify-between">
        <Logo />
        <div className="flex items-center gap-1">
          <LanguageMenu crowded />
          <ThemeToggle />
          <Button variant="ghost" onClick={() => finish.mutate()} disabled={finish.isPending}>
            {t("skip")}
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
  const t = useTranslations("onboarding");
  const rules = [
    { title: t("onlyFiles.title"), text: t("onlyFiles.text") },
    { title: t("source.title"), text: t("source.text") },
    { title: t("where.title"), text: t(`where.${account.ai_mode}`) },
  ];
  return (
    <>
      <h1 className="text-display-xl">{t("title")}</h1>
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
        {t("next")}
      </Button>
    </>
  );
}

function FirstFile({ onDone, busy }: { onDone: () => void; busy: boolean }) {
  const t = useTranslations("onboarding");
  const words = useTranslations();
  const { data: files = [] } = useFiles();
  const uploading = useUploading();
  const ready = files.some((file) => file.status === "ready");
  const started = files.length > 0 || uploading.length > 0;
  return (
    <>
      <h1 className="text-display-xl">{t("addTitle")}</h1>
      <p className="mt-4 mb-8 text-lg">{t("addText")}</p>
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
                {file.error && (
                  <span className="block text-sm text-danger">{savedText(words, file.error)}</span>
                )}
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
          {t(ready ? "start" : "preparing")}
        </Button>
      )}
    </>
  );
}
