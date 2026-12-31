"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { AuthForm, textLink } from "@/components/auth-form";
import { GoogleSignIn } from "@/components/google-sign-in";
import { PasskeySignIn } from "@/components/passkey-sign-in";
import { Field, PasswordField } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { safeNext } from "@/lib/safe-next";
import { useSignInAnswer } from "@/lib/signed-in";
import type { SignInAnswer } from "@/lib/types";

export default function SignInPage() {
  const t = useTranslations("auth");
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const follow = useSignInAnswer(next);

  return (
    <AuthForm
      title={t("signIn.title")}
      intro={t("signIn.intro")}
      action={t("signIn.action")}
      before={<GoogleSignIn failed={params.get("error") === "google"} next={next} />}
      onSubmit={async (values) => {
        follow(await api<SignInAnswer>("/auth/sign-in", { method: "POST", body: values }));
      }}
      after={<PasskeySignIn next={next} />}
      footer={t.rich("signIn.footer", {
        link: (text) => (
          <Link href="/sign-up" className={textLink}>
            {text}
          </Link>
        ),
      })}
    >
      {/* "webauthn" lets the browser offer passkeys here. It has to be the last word. */}
      <Field
        label={t("email")}
        name="email"
        type="email"
        autoComplete="username webauthn"
        required
        autoFocus
      />
      <PasswordField
        label={t("password")}
        name="password"
        autoComplete="current-password"
        required
        action={
          <Link href="/forgot-password" className={textLink}>
            {t("signIn.forgot")}
          </Link>
        }
      />
    </AuthForm>
  );
}
