"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useSignOut } from "@/components/app/sidebar";
import { AuthForm, textLink } from "@/components/auth-form";
import { CodeInput } from "@/components/code-input";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Skeleton, Spinner } from "@/components/ui/misc";
import { Link, useRouter } from "@/i18n/navigation";
import { api, ApiError } from "@/lib/api";
import { useErrorText } from "@/lib/api-text";
import { keys, useAccount, useAction, useEmailCheck, useWaitingAccount } from "@/lib/queries";
import type { Account, EmailCheck } from "@/lib/types";

const appStart = (account: Account) => (account.onboarded ? "/app" : "/onboarding");

/** Whole seconds until a moment, counted down on the page. */
function useSecondsUntil(moment: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  return Math.max(0, Math.ceil((moment - now) / 1000));
}

/** For someone who just signed up. It also moves on when the button in the email is pressed elsewhere. */
export function EnterCode() {
  const t = useTranslations("common");
  const errorText = useErrorText();
  const { data: account, error, refetch } = useWaitingAccount();
  const router = useRouter();
  const signedOut = error instanceof ApiError && error.status === 401;

  useEffect(() => {
    if (signedOut) router.replace("/sign-in");
    else if (account && !account.email_check_due) router.replace(appStart(account));
  }, [signedOut, account, router]);

  if (account?.email_check_due && !signedOut) return <CodePage account={account} />;
  if (error && !signedOut)
    return (
      <div role="alert">
        <h1 className="text-display-md">{t("serverDown")}</h1>
        <p className="mt-3 leading-relaxed">{errorText(error)}</p>
        <Button className="mt-6" onClick={() => refetch()}>
          {t("tryAgain")}
        </Button>
      </div>
    );
  return (
    <div role="status" className="grid gap-4">
      <span className="sr-only">{t("loading")}</span>
      <Skeleton className="h-12 w-3/4" />
      <Skeleton className="h-5" />
      <Skeleton className="mt-6 h-14" />
      <Skeleton className="h-13" />
    </div>
  );
}

function CodePage({ account }: { account: Account }) {
  const t = useTranslations("verify");
  const [changing, setChanging] = useState(false);
  const [emails, setEmails] = useState(0);
  const client = useQueryClient();
  /** The API says what is true after an email was sent. If none could be sent, the page is over. */
  const sent = async (check: EmailCheck) => {
    client.setQueryData(keys.emailCheck, check);
    await client.invalidateQueries({ queryKey: keys.account });
    if (check.due) toast.success(t("resent"));
    setChanging(false);
    setEmails((count) => count + 1);
  };
  return changing ? (
    <ChangeAddress email={account.email} onSent={sent} onBack={() => setChanging(false)} />
  ) : (
    // A new email starts over: the old figures and the old error are gone.
    <CodeForm
      key={emails}
      email={account.email}
      onSent={sent}
      onChangeAddress={() => setChanging(true)}
    />
  );
}

function CodeForm({
  email,
  onSent,
  onChangeAddress,
}: {
  email: string;
  onSent: (check: EmailCheck) => Promise<void>;
  onChangeAddress: () => void;
}) {
  const t = useTranslations("verify");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const { data: check } = useEmailCheck();
  const client = useQueryClient();
  const signOut = useSignOut();

  return (
    <>
      <AuthForm
        title={t("title")}
        intro={t(check?.expired ? "introExpired" : "intro", { email })}
        action={t("action")}
        onSubmit={async (values) => {
          setBusy(true);
          try {
            await api("/auth/verify-email", { method: "POST", body: { code: values.code } });
            await client.invalidateQueries({ queryKey: keys.account });
          } catch (error) {
            // A code that was refused has to be typed again. After a lost connection it is still good.
            if (error instanceof ApiError && error.status === 400) {
              setCode("");
              void client.invalidateQueries({ queryKey: keys.emailCheck });
            }
            throw error;
          } finally {
            setBusy(false);
          }
        }}
      >
        <CodeInput label={t("label")} value={code} onChange={setCode} readOnly={busy} />
      </AuthForm>
      <Resend onSent={onSent} />
      <p className="mt-4 text-sm">
        {t.rich("wrongAddress", {
          change: (text) => (
            <button type="button" onClick={onChangeAddress} className={textLink}>
              {text}
            </button>
          ),
        })}
      </p>
      <p className="mt-4 text-sm">
        {t.rich("notYou", {
          leave: (text) => (
            <button type="button" onClick={signOut} className={textLink}>
              {text}
            </button>
          ),
        })}
      </p>
    </>
  );
}

function Resend({ onSent }: { onSent: (check: EmailCheck) => Promise<void> }) {
  const t = useTranslations("verify");
  const { data: check, dataUpdatedAt } = useEmailCheck();
  const seconds = useSecondsUntil(dataUpdatedAt + (check?.resend_in ?? 0) * 1000);
  const { mutate, isPending } = useAction(
    async () => onSent(await api<EmailCheck>("/auth/verify-email/resend", { method: "POST" })),
    { refresh: [keys.emailCheck] },
  );
  return (
    <div className="mt-6 border-t border-hairline pt-6 text-sm">
      <p>{t("spam")}</p>
      <Button
        variant="secondary"
        className="mt-3 tabular-nums disabled:text-quiet disabled:opacity-100"
        disabled={!check || seconds > 0 || isPending}
        onClick={() => mutate()}
      >
        {isPending && <Spinner />}
        {seconds > 0 ? t("resendIn", { seconds }) : t("resend")}
      </Button>
    </div>
  );
}

function ChangeAddress({
  email,
  onSent,
  onBack,
}: {
  email: string;
  onSent: (check: EmailCheck) => Promise<void>;
  onBack: () => void;
}) {
  const t = useTranslations();
  return (
    <AuthForm
      title={t("verify.change.title")}
      intro={t("verify.change.intro")}
      action={t("verify.change.action")}
      onSubmit={async (values) =>
        onSent(
          await api<EmailCheck>("/auth/verify-email/address", { method: "POST", body: values }),
        )
      }
      footer={
        <button type="button" onClick={onBack} className={textLink}>
          {t("verify.change.back")}
        </button>
      }
    >
      <Field
        label={t("auth.email")}
        name="email"
        type="email"
        autoComplete="email"
        defaultValue={email}
        required
        autoFocus
      />
    </AuthForm>
  );
}

/**
 * The button in the email leads here. Mail scanners open links too, so opening the page changes
 * nothing. In the browser that waits for the code it goes on by itself, everywhere else a person has
 * to press the button.
 */
export function OpenedLink({ token }: { token: string }) {
  const t = useTranslations("verify");
  const errorText = useErrorText();
  const { data: account, isPending: loading } = useAccount();
  const router = useRouter();
  const client = useQueryClient();
  const started = useRef(false);
  const { mutate, isPending, error, data } = useMutation({
    mutationFn: () =>
      api<{ email: string }>("/auth/verify-email/link", { method: "POST", body: { token } }),
    onSettled: () => client.invalidateQueries({ queryKey: keys.account }),
  });
  const waitsHere = account?.email_check_due;
  const mine = data && account?.email === data.email && !waitsHere;

  useEffect(() => {
    if (!waitsHere || started.current) return;
    started.current = true;
    mutate();
  }, [waitsHere, mutate]);

  useEffect(() => {
    if (mine) router.replace(appStart(account));
  }, [mine, account, router]);

  if (data)
    return (
      <div role="status">
        <h1 className="text-display-xl">{t("done.title")}</h1>
        <p className="mt-3 leading-relaxed">{t("done.text", { email: data.email })}</p>
        {!mine && (
          <Button asChild variant="secondary" size="lg" className="mt-8">
            <Link href="/sign-in">{t("done.signIn")}</Link>
          </Button>
        )}
      </div>
    );

  if (error instanceof ApiError && error.code === "bad_link")
    return (
      <div role="alert">
        <h1 className="text-display-xl">{t("dead.title")}</h1>
        <p className="mt-3 leading-relaxed">{t("dead.text")}</p>
        <Button asChild size="lg" className="mt-8">
          {waitsHere ? (
            <Link href="/verify-email">{t("dead.useCode")}</Link>
          ) : account ? (
            <Link href="/app">{t("dead.open")}</Link>
          ) : (
            <Link href="/sign-in">{t("dead.signIn")}</Link>
          )}
        </Button>
      </div>
    );

  return (
    <>
      <h1 className="text-display-xl">{t("link.title")}</h1>
      <p className="mt-3 leading-relaxed">{t("link.text")}</p>
      {error && (
        <p
          key={error.message}
          role="alert"
          className="shake mt-6 rounded-sm bg-danger/10 px-3 py-2.5 text-sm font-medium text-danger"
        >
          {errorText(error)}
        </p>
      )}
      <Button
        size="lg"
        className="mt-8"
        disabled={loading || isPending || (waitsHere && !error)}
        onClick={() => mutate()}
      >
        {(loading || isPending) && <Spinner />}
        {t("action")}
      </Button>
    </>
  );
}
