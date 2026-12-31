"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { AuthForm, textLink } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { BackupCodeField, CodeField } from "@/components/ui/code-field";
import { Skeleton } from "@/components/ui/misc";
import { Link } from "@/i18n/navigation";
import { api, ApiError } from "@/lib/api";
import { useErrorText } from "@/lib/api-text";
import { signInWithPasskey, usePasskeySupport } from "@/lib/passkeys";
import { useSecondStep } from "@/lib/queries";
import { safeNext } from "@/lib/safe-next";
import { useSignInAnswer } from "@/lib/signed-in";
import type { SecondStep, SignInAnswer } from "@/lib/types";

type Way = "passkey" | "app" | "backup";

export default function TwoStepPage() {
  const t = useTranslations();
  const errorText = useErrorText();
  const next = safeNext(useSearchParams().get("next"));
  const { data: step, error } = useSecondStep();
  // Set when the API ends this attempt, after ten minutes or five wrong codes.
  const [over, setOver] = useState<Error | null>(null);

  const reason = over ?? error;
  if (reason) {
    return (
      <div role="alert">
        <h1 className="text-display-md">{t("twoStep.again")}</h1>
        <p className="mt-3 leading-relaxed">{errorText(reason)}</p>
        <Button asChild size="lg" className="mt-8">
          <Link href={`/sign-in?next=${encodeURIComponent(next)}`}>{t("auth.backToSignIn")}</Link>
        </Button>
      </div>
    );
  }
  if (!step) {
    return (
      <div role="status" className="grid gap-5">
        <span className="sr-only">{t("common.loading")}</span>
        <Skeleton className="h-12" />
        <Skeleton className="h-6 w-3/4" />
        <Skeleton className="mt-6 h-13" />
      </div>
    );
  }
  return <Ask step={step} next={next} onOver={setOver} />;
}

function Ask({
  step,
  next,
  onOver,
}: {
  step: SecondStep;
  next: string;
  onOver: (reason: Error) => void;
}) {
  const t = useTranslations("twoStep");
  const words = useTranslations();
  const supported = usePasskeySupport();
  const follow = useSignInAnswer(next);
  const field = useRef<HTMLInputElement>(null);
  const passkey = step.passkey && supported;
  const [picked, pick] = useState<Way | null>(null);
  const way = picked ?? (passkey ? "passkey" : step.app ? "app" : "backup");

  /** Follows the answer. An attempt that is over takes the whole page, other errors stay here. */
  const send = async (answer: () => Promise<SignInAnswer>) => {
    try {
      follow(await answer());
    } catch (error) {
      if (error instanceof ApiError && error.code === "sign_in_again") onOver(error);
      field.current?.select();
      throw error;
    }
  };
  const sendCode = ({ code }: Record<string, string>) =>
    send(() => api<SignInAnswer>("/auth/second-step", { method: "POST", body: { code } }));

  const others = (
    <span className="grid justify-items-start gap-3">
      {passkey && way !== "passkey" && (
        <Other onClick={() => pick("passkey")}>{t("passkey.instead")}</Other>
      )}
      {step.app && way !== "app" && <Other onClick={() => pick("app")}>{t("app.instead")}</Other>}
      {way !== "backup" && <Other onClick={() => pick("backup")}>{t("backup.instead")}</Other>}
      <Link href={`/sign-in?next=${encodeURIComponent(next)}`} className={textLink}>
        {words("auth.backToSignIn")}
      </Link>
    </span>
  );

  if (way === "passkey") {
    return (
      <AuthForm
        key={way}
        title={t("passkey.title")}
        intro={t("passkey.intro")}
        action={words("common.usePasskey")}
        onSubmit={() => send(() => signInWithPasskey("/auth/second-step/passkey-options"))}
        footer={others}
      />
    );
  }
  if (way === "app") {
    return (
      <AuthForm
        key={way}
        title={t("app.title")}
        intro={t("app.intro")}
        action={t("proceed")}
        onSubmit={sendCode}
        footer={others}
      >
        <CodeField ref={field} autoFocus />
      </AuthForm>
    );
  }
  return (
    <AuthForm
      key={way}
      title={t("backup.title")}
      intro={t("backup.intro")}
      action={t("proceed")}
      onSubmit={sendCode}
      footer={others}
    >
      <BackupCodeField ref={field} autoFocus />
    </AuthForm>
  );
}

function Other({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button type="button" onClick={onClick} className={textLink}>
      {children}
    </button>
  );
}
