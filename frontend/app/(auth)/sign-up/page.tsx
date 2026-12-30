"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthForm, textLink } from "@/components/auth-form";
import { Field } from "@/components/ui/field";
import { api } from "@/lib/api";
import { keys } from "@/lib/queries";
import type { Account } from "@/lib/types";

export default function SignUpPage() {
  const router = useRouter();
  const client = useQueryClient();

  return (
    <AuthForm
      title="Create your account"
      action="Create account"
      onSubmit={async (values) => {
        const account = await api<Account>("/auth/sign-up", { method: "POST", body: values });
        client.clear();
        client.setQueryData(keys.account, account);
        router.push("/onboarding");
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
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={8}
        hint="At least 8 characters"
        required
      />
    </AuthForm>
  );
}
