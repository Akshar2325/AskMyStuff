"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { AuthForm, textLink } from "@/components/auth-form";
import { PasswordField } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/misc";
import { Link, useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { useSignInAnswer } from "@/lib/signed-in";
import type { Account, NewPasswordCheck } from "@/lib/types";

/**
 * Reached from the link in an email, which has a token. After a backup code or "This wasn't me" there
 * is none.
 */
export default function ResetPasswordPage() {
  const token = useSearchParams().get("token");
  return token ? <FromEmail token={token} /> : <Allowed />;
}

function NewPassword() {
  const t = useTranslations("auth.reset");
  return (
    <PasswordField
      label={t("label")}
      name="password"
      autoComplete="new-password"
      minLength={8}
      required
      autoFocus
    />
  );
}

function FromEmail({ token }: { token: string }) {
  const t = useTranslations("auth.reset");
  const router = useRouter();
  return (
    <AuthForm
      title={t("title")}
      intro={t("intro")}
      action={t("action")}
      onSubmit={async ({ password }) => {
        await api("/auth/reset-password", { method: "POST", body: { token, password } });
        toast.success(t("saved"));
        router.push("/sign-in");
      }}
    >
      <NewPassword />
    </AuthForm>
  );
}

/** The API knows from a cookie whose password this is, and what was proven before. */
function Allowed() {
  const t = useTranslations("auth.reset");
  const common = useTranslations("common");
  const router = useRouter();
  const notMe = useSearchParams().get("why") === "not-me";
  const follow = useSignInAnswer("/app/settings?lost=device#security");
  const { data: waiting, error } = useQuery({
    queryKey: ["new-password"],
    queryFn: () => api<NewPasswordCheck>("/auth/new-password"),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  if (error) return <Incomplete />;
  if (!waiting) {
    return (
      <div role="status" className="grid gap-5">
        <span className="sr-only">{common("loading")}</span>
        <Skeleton className="h-12" />
        <Skeleton className="h-11" />
      </div>
    );
  }
  const { has_password: again, signs_in: signsIn, older_changes: older } = waiting;
  return (
    <AuthForm
      title={t(again ? "title" : "titleFirst")}
      intro={t(
        notMe
          ? "introNotMe"
          : again
            ? signsIn
              ? "introNew"
              : "introNewSignIn"
            : signsIn
              ? "introFirst"
              : "introFirstSignIn",
      )}
      action={t(signsIn ? "actionSignIn" : "action")}
      before={
        notMe &&
        older > 0 && (
          // Whoever made an older change may still have a way in.
          <p role="status" className="mt-5 rounded-md bg-cream px-4 py-3 text-sm text-ink">
            {t("olderChanges", { count: older })}
          </p>
        )
      }
      onSubmit={async ({ password }) => {
        const { account } = await api<{ account: Account | null }>("/auth/new-password", {
          method: "POST",
          body: { password },
        });
        if (account) {
          toast.success(t("savedSignedIn"));
          follow(account);
        } else {
          toast.success(t("saved"));
          router.push("/sign-in");
        }
      }}
    >
      <NewPassword />
    </AuthForm>
  );
}

function Incomplete() {
  const t = useTranslations("auth.reset");
  return (
    <>
      <h1 className="text-display-md">{t("brokenTitle")}</h1>
      <p className="mt-3 leading-relaxed">
        {t.rich("brokenText", {
          link: (text) => (
            <Link href="/forgot-password" className={textLink}>
              {text}
            </Link>
          ),
        })}
      </p>
    </>
  );
}
