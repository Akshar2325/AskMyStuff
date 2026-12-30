"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthForm, textLink } from "@/components/auth-form";
import { Field, PasswordField } from "@/components/ui/field";
import { api } from "@/lib/api";
import { keys } from "@/lib/queries";
import { safeNext } from "@/lib/safe-next";
import type { Account } from "@/lib/types";

export default function SignInPage() {
  const router = useRouter();
  const client = useQueryClient();
  const next = safeNext(useSearchParams().get("next"));

  return (
    <AuthForm
      title="Welcome back"
      intro="Your files and chats are where you left them."
      action="Sign in"
      onSubmit={async (values) => {
        const account = await api<Account>("/auth/sign-in", { method: "POST", body: values });
        client.clear();
        client.setQueryData(keys.account, account);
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
