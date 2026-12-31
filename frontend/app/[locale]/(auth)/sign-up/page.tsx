"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { AuthForm, textLink } from "@/components/auth-form";
import { GoogleSignIn } from "@/components/google-sign-in";
import { Field, PasswordField } from "@/components/ui/field";
import { Link, useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { rememberName } from "@/lib/known-name";
import { keys } from "@/lib/queries";
import type { Account } from "@/lib/types";

export default function SignUpPage() {
  const t = useTranslations("auth");
  const router = useRouter();
  const client = useQueryClient();

  return (
    <AuthForm
      title={t("signUp.title")}
      intro={t("signUp.intro")}
      action={t("signUp.action")}
      before={<GoogleSignIn />}
      onSubmit={async (values) => {
        const account = await api<Account>("/auth/sign-up", { method: "POST", body: values });
        client.clear();
        client.setQueryData(keys.account, account);
        rememberName(account.name);
        router.push(account.email_check_due ? "/verify-email" : "/onboarding");
      }}
      footer={t.rich("signUp.footer", {
        signin: (text) => (
          <Link href="/sign-in" className={textLink}>
            {text}
          </Link>
        ),
        privacy: (text) => (
          <Link href="/privacy" className={textLink}>
            {text}
          </Link>
        ),
      })}
    >
      <Field label={t("name")} name="name" autoComplete="name" maxLength={80} required autoFocus />
      <Field label={t("email")} name="email" type="email" autoComplete="email" required />
      <PasswordField
        label={t("password")}
        name="password"
        autoComplete="new-password"
        minLength={8}
        required
      />
    </AuthForm>
  );
}
