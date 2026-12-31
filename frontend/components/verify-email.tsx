"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useSignOut } from "@/components/app/sidebar";
import { AuthForm, textLink } from "@/components/auth-form";
import { CodeInput } from "@/components/code-input";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Skeleton, Spinner } from "@/components/ui/misc";
import { api, ApiError } from "@/lib/api";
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
        <h1 className="text-display-md">The server isn’t answering</h1>
        <p className="mt-3 leading-relaxed">{error.message}</p>
        <Button className="mt-6" onClick={() => refetch()}>
          Try again
        </Button>
      </div>
    );
  return (
    <div role="status" className="grid gap-4">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-12 w-3/4" />
      <Skeleton className="h-5" />
      <Skeleton className="mt-6 h-14" />
      <Skeleton className="h-13" />
    </div>
  );
}

function CodePage({ account }: { account: Account }) {
  const [changing, setChanging] = useState(false);
  const [emails, setEmails] = useState(0);
  const client = useQueryClient();
  /** The API says what is true after an email was sent. If none could be sent, the page is over. */
  const sent = async (check: EmailCheck) => {
    client.setQueryData(keys.emailCheck, check);
    await client.invalidateQueries({ queryKey: keys.account });
    if (check.due) toast.success("A new code is on its way. Older ones stopped working.");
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
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const { data: check } = useEmailCheck();
  const client = useQueryClient();
  const signOut = useSignOut();

  return (
    <>
      <AuthForm
        title="Check your email"
        intro={
          check?.expired
            ? `The code we sent to ${email} does not work anymore. Send a new one to go on.`
            : `We sent a 6-digit code to ${email}. It works for 15 minutes.`
        }
        action="Verify my email"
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
        <CodeInput label="Your code" value={code} onChange={setCode} readOnly={busy} />
      </AuthForm>
      <Resend onSent={onSent} />
      <p className="mt-4 text-sm">
        Wrong address?{" "}
        <button type="button" onClick={onChangeAddress} className={textLink}>
          Change it
        </button>
      </p>
      <p className="mt-4 text-sm">
        Not you?{" "}
        <button type="button" onClick={signOut} className={textLink}>
          Sign out
        </button>
      </p>
    </>
  );
}

function Resend({ onSent }: { onSent: (check: EmailCheck) => Promise<void> }) {
  const { data: check, dataUpdatedAt } = useEmailCheck();
  const seconds = useSecondsUntil(dataUpdatedAt + (check?.resend_in ?? 0) * 1000);
  const { mutate, isPending } = useAction(
    async () => onSent(await api<EmailCheck>("/auth/verify-email/resend", { method: "POST" })),
    { refresh: [keys.emailCheck] },
  );
  return (
    <div className="mt-6 border-t border-hairline pt-6 text-sm">
      <p>Nothing there? Look in the spam folder too.</p>
      <Button
        variant="secondary"
        className="mt-3 tabular-nums disabled:text-quiet disabled:opacity-100"
        disabled={!check || seconds > 0 || isPending}
        onClick={() => mutate()}
      >
        {isPending && <Spinner />}
        {seconds > 0 ? `Send a new code in ${seconds} s` : "Send a new code"}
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
  return (
    <AuthForm
      title="Change your email"
      intro="We’ll send a new code to the address you enter here."
      action="Send the code"
      onSubmit={async (values) =>
        onSent(
          await api<EmailCheck>("/auth/verify-email/address", { method: "POST", body: values }),
        )
      }
      footer={
        <button type="button" onClick={onBack} className={textLink}>
          Back to the code
        </button>
      }
    >
      <Field
        label="Email"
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
        <h1 className="text-display-xl">Your email is verified</h1>
        <p className="mt-3 leading-relaxed">
          Go back to where you signed up for {data.email}. That page has moved on by itself.
        </p>
        {!mine && (
          <Button asChild variant="secondary" size="lg" className="mt-8">
            <Link href="/sign-in">Sign in here instead</Link>
          </Button>
        )}
      </div>
    );

  if (error instanceof ApiError && error.code === "bad_link")
    return (
      <div role="alert">
        <h1 className="text-display-xl">This link does not work anymore</h1>
        <p className="mt-3 leading-relaxed">
          It works once, for 15 minutes, and only in the newest email. If your email is verified
          already, there is nothing left to do.
        </p>
        <Button asChild size="lg" className="mt-8">
          {waitsHere ? (
            <Link href="/verify-email">Use a code instead</Link>
          ) : account ? (
            <Link href="/app">Open AskMyStuff</Link>
          ) : (
            <Link href="/sign-in">Sign in</Link>
          )}
        </Button>
      </div>
    );

  return (
    <>
      <h1 className="text-display-xl">Verify your email</h1>
      <p className="mt-3 leading-relaxed">
        Did you just sign up for AskMyStuff? Then press the button to finish. If not, close this
        page and nothing happens.
      </p>
      {error && (
        <p
          key={error.message}
          role="alert"
          className="shake mt-6 rounded-sm bg-danger/10 px-3 py-2.5 text-sm font-medium text-danger"
        >
          {error.message}
        </p>
      )}
      <Button
        size="lg"
        className="mt-8"
        disabled={loading || isPending || (waitsHere && !error)}
        onClick={() => mutate()}
      >
        {(loading || isPending) && <Spinner />}
        Verify my email
      </Button>
    </>
  );
}
