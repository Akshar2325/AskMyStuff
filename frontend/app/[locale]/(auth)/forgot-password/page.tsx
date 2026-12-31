"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { AuthForm, textLink } from "@/components/auth-form";
import { Field } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";

export default function ForgotPasswordPage() {
  const t = useTranslations("auth");
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (sentTo) {
    return (
      <div role="status">
        <h1 className="text-display-md">{t("forgot.sentTitle")}</h1>
        <p className="mt-3 leading-relaxed">{t("forgot.sentText", { email: sentTo })}</p>
        <Link href="/sign-in" className={`mt-6 inline-block text-sm ${textLink}`}>
          {t("backToSignIn")}
        </Link>
      </div>
    );
  }

  return (
    <AuthForm
      title={t("forgot.title")}
      intro={t("forgot.intro")}
      action={t("forgot.action")}
      onSubmit={async ({ email }) => {
        await api("/auth/forgot-password", { method: "POST", body: { email } });
        setSentTo(email);
      }}
      footer={
        <Link href="/sign-in" className={textLink}>
          {t("backToSignIn")}
        </Link>
      }
    >
      <Field label={t("email")} name="email" type="email" autoComplete="email" required autoFocus />
    </AuthForm>
  );
}
