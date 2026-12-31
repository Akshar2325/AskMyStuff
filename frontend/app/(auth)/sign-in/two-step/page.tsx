"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { AuthForm, textLink } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { BackupCodeField, CodeField } from "@/components/ui/code-field";
import { Skeleton } from "@/components/ui/misc";
import { api, ApiError } from "@/lib/api";
import { signInWithPasskey, usePasskeySupport } from "@/lib/passkeys";
import { useSecondStep } from "@/lib/queries";
import { safeNext } from "@/lib/safe-next";
import { useSignInAnswer } from "@/lib/signed-in";
import type { SecondStep, SignInAnswer } from "@/lib/types";

type Way = "passkey" | "app" | "backup";

export default function TwoStepPage() {
  const next = safeNext(useSearchParams().get("next"));
  const { data: step, error } = useSecondStep();
  // Set when the API ends this attempt, after ten minutes or five wrong codes.
  const [over, setOver] = useState<string | null>(null);

  const message = over ?? error?.message;
  if (message) {
    return (
      <div role="alert">
        <h1 className="text-display-md">Start again</h1>
        <p className="mt-3 leading-relaxed">{message}</p>
        <Button asChild size="lg" className="mt-8">
          <Link href={`/sign-in?next=${encodeURIComponent(next)}`}>Back to sign in</Link>
        </Button>
      </div>
    );
  }
  if (!step) {
    return (
      <div role="status" className="grid gap-5">
        <span className="sr-only">Loading</span>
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
  onOver: (message: string) => void;
}) {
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
      if (error instanceof ApiError && error.code === "sign_in_again") onOver(error.message);
      field.current?.select();
      throw error;
    }
  };
  const sendCode = ({ code }: Record<string, string>) =>
    send(() => api<SignInAnswer>("/auth/second-step", { method: "POST", body: { code } }));

  const others = (
    <span className="grid justify-items-start gap-3">
      {passkey && way !== "passkey" && (
        <Other onClick={() => pick("passkey")}>Use a passkey instead</Other>
      )}
      {step.app && way !== "app" && (
        <Other onClick={() => pick("app")}>Use a code from your app instead</Other>
      )}
      {way !== "backup" && <Other onClick={() => pick("backup")}>Use a backup code</Other>}
      <Link href={`/sign-in?next=${encodeURIComponent(next)}`} className={textLink}>
        Back to sign in
      </Link>
    </span>
  );

  if (way === "passkey") {
    return (
      <AuthForm
        key={way}
        title="Confirm it’s you"
        intro="Use your fingerprint, your face or your screen lock. A phone nearby or a security key works too."
        action="Use a passkey"
        onSubmit={() => send(() => signInWithPasskey("/auth/second-step/passkey-options"))}
        footer={others}
      />
    );
  }
  if (way === "app") {
    return (
      <AuthForm
        key={way}
        title="Enter your code"
        intro="Open your authenticator app and type the six digits it shows for AskMyStuff."
        action="Continue"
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
      title="Use a backup code"
      intro="It works once. You’ll choose a new password next, in case someone else has what you lost."
      action="Continue"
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
