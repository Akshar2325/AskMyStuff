"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AuthForm, textLink } from "@/components/auth-form";
import { GoogleSignIn } from "@/components/google-sign-in";
import { PasskeySignIn } from "@/components/passkey-sign-in";
import { Field, PasswordField } from "@/components/ui/field";
import { api } from "@/lib/api";
import { safeNext } from "@/lib/safe-next";
import { useSignInAnswer } from "@/lib/signed-in";
import type { SignInAnswer } from "@/lib/types";

export default function SignInPage() {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const follow = useSignInAnswer(next);

  return (
    <AuthForm
      title="Welcome back"
      intro="Your files and chats are where you left them."
      action="Sign in"
      before={<GoogleSignIn failed={params.get("error") === "google"} next={next} />}
      onSubmit={async (values) => {
        follow(await api<SignInAnswer>("/auth/sign-in", { method: "POST", body: values }));
      }}
      after={<PasskeySignIn next={next} />}
      footer={
        <>
          New here?{" "}
          <Link href="/sign-up" className={textLink}>
            Create an account
          </Link>
        </>
      }
    >
      {/* "webauthn" lets the browser offer passkeys here. It has to be the last word. */}
      <Field
        label="Email"
        name="email"
        type="email"
        autoComplete="username webauthn"
        required
        autoFocus
      />
      <PasswordField
        label="Password"
        name="password"
        autoComplete="current-password"
        required
        action={
          <Link href="/forgot-password" className={textLink}>
            Forgot it?
          </Link>
        }
      />
    </AuthForm>
  );
}
