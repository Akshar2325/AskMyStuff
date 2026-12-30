"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { AuthForm, textLink } from "@/components/auth-form";
import { Field } from "@/components/ui/field";
import { api } from "@/lib/api";

export default function ResetPasswordPage() {
  const router = useRouter();
  const token = useSearchParams().get("token");

  if (!token) {
    return (
      <>
        <h1 className="text-display-md">This link is incomplete</h1>
        <p className="mt-3 leading-relaxed">
          Open the link from your email again, or{" "}
          <Link href="/forgot-password" className={textLink}>
            ask for a new one
          </Link>
          .
        </p>
      </>
    );
  }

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
      <Field
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={8}
        hint="At least 8 characters"
        required
        autoFocus
      />
    </AuthForm>
  );
}
