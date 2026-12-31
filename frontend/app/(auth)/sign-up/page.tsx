"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthForm, textLink } from "@/components/auth-form";
import { GoogleSignIn } from "@/components/google-sign-in";
import { Field, PasswordField } from "@/components/ui/field";
import { api } from "@/lib/api";
import { rememberName } from "@/lib/known-name";
import { keys } from "@/lib/queries";
import type { Account } from "@/lib/types";

export default function SignUpPage() {
  const router = useRouter();
  const client = useQueryClient();

  return (
    <AuthForm
      title="Create your account"
      intro="Then add a file and ask it something. It takes about a minute."
      action="Create account"
      before={<GoogleSignIn />}
      onSubmit={async (values) => {
        const account = await api<Account>("/auth/sign-up", { method: "POST", body: values });
        client.clear();
        client.setQueryData(keys.account, account);
        rememberName(account.name);
        router.push(account.email_check_due ? "/verify-email" : "/onboarding");
      }}
      footer={
        <>
          Already have an account?{" "}
          <Link href="/sign-in" className={textLink}>
            Sign in
          </Link>
          . Read what happens to your files in the{" "}
          <Link href="/privacy" className={textLink}>
            privacy notice
          </Link>
          .
        </>
      }
    >
      <Field label="Name" name="name" autoComplete="name" maxLength={80} required autoFocus />
      <Field label="Email" name="email" type="email" autoComplete="email" required />
      <PasswordField
        label="Password"
        name="password"
        autoComplete="new-password"
        minLength={8}
        required
      />
    </AuthForm>
  );
}
