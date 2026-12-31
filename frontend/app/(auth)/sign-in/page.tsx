"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthForm, textLink } from "@/components/auth-form";
import { GoogleSignIn } from "@/components/google-sign-in";
import { Field, PasswordField } from "@/components/ui/field";
import { api } from "@/lib/api";
import { rememberName } from "@/lib/known-name";
import { keys } from "@/lib/queries";
import { safeNext } from "@/lib/safe-next";
import type { Account } from "@/lib/types";

export default function SignInPage() {
  const router = useRouter();
  const client = useQueryClient();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));

  return (
    <AuthForm
      title="Welcome back"
      intro="Your files and chats are where you left them."
      action="Sign in"
      before={<GoogleSignIn failed={params.get("error") === "google"} />}
      onSubmit={async (values) => {
        const account = await api<Account>("/auth/sign-in", { method: "POST", body: values });
        client.clear();
        client.setQueryData(keys.account, account);
        rememberName(account.name);
        router.push(account.onboarded ? next : "/onboarding");
      }}
      footer={
        <>
          New here?{" "}
          <Link href="/sign-up" className={textLink}>
            Create an account
          </Link>
        </>
      }
    >
      <Field label="Email" name="email" type="email" autoComplete="email" required autoFocus />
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
