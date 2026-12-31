"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { AuthForm, textLink } from "@/components/auth-form";
import { PasswordField } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { useSignInAnswer } from "@/lib/signed-in";
import type { Account } from "@/lib/types";

/** Reached from the link in an email, which has a token, or after a backup code, which has none. */
export default function ResetPasswordPage() {
  const token = useSearchParams().get("token");
  return token ? <FromEmail token={token} /> : <AfterBackupCode />;
}

const newPassword = (
  <PasswordField
    label="New password"
    name="password"
    autoComplete="new-password"
    minLength={8}
    required
    autoFocus
  />
);

function FromEmail({ token }: { token: string }) {
  const router = useRouter();
  return (
    <AuthForm
      title="Choose a new password"
      intro="You’ll be signed out on every device."
      action="Save password"
      onSubmit={async ({ password }) => {
        await api("/auth/reset-password", { method: "POST", body: { token, password } });
        toast.success("Password saved. Sign in with the new one.");
        router.push("/sign-in");
      }}
    >
      {newPassword}
    </AuthForm>
  );
}

/** The API knows from a cookie whose password this is, and what was proven before. */
function AfterBackupCode() {
  const router = useRouter();
  const follow = useSignInAnswer("/app/settings?lost=device#security");
  const { data: waiting, error } = useQuery({
    queryKey: ["new-password"],
    queryFn: () => api<{ has_password: boolean; signs_in: boolean }>("/auth/new-password"),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  if (error) return <Incomplete />;
  if (!waiting) {
    return (
      <div role="status" className="grid gap-5">
        <span className="sr-only">Loading</span>
        <Skeleton className="h-12" />
        <Skeleton className="h-11" />
      </div>
    );
  }
  return (
    <AuthForm
      title={waiting.has_password ? "Choose a new password" : "Choose a password"}
      intro={introAfterCode(waiting.has_password, waiting.signs_in)}
      action={waiting.signs_in ? "Save and sign in" : "Save password"}
      onSubmit={async ({ password }) => {
        const { account } = await api<{ account: Account | null }>("/auth/new-password", {
          method: "POST",
          body: { password },
        });
        if (account) {
          toast.success("Password saved");
          follow(account);
        } else {
          toast.success("Password saved. Sign in with the new one.");
          router.push("/sign-in");
        }
      }}
    >
      {newPassword}
    </AuthForm>
  );
}

function introAfterCode(hasPassword: boolean, signsIn: boolean) {
  if (hasPassword)
    return signsIn
      ? "Your backup code worked. In case something was lost or stolen, choose a new password. Every other device will be signed out."
      : "That was one of your backup codes. Choose a new password, then sign in with it. Every device will be signed out.";
  return signsIn
    ? "Your backup code worked. Until now you signed in with Google only. With a password you have a second way in. Every other device will be signed out."
    : "That was one of your backup codes. Until now you signed in with Google only. Choose a password, then sign in with it.";
}

function Incomplete() {
  return (
    <>
      <h1 className="text-display-md">This link is incomplete</h1>
      <p className="mt-3 leading-relaxed">
        Open the link from your email again, or{" "}
        <Link href="/forgot-password" className={textLink}>
          ask for a new one
        </Link>
        . If you used a backup code, sign in again.
      </p>
    </>
  );
}
