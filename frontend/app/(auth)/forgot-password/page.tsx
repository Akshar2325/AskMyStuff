"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthForm, textLink } from "@/components/auth-form";
import { Field } from "@/components/ui/field";
import { api } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (sentTo) {
    return (
      <div role="status">
        <h1 className="text-display-md">Check your email</h1>
        <p className="mt-3 leading-relaxed">
          If {sentTo} has an account, a link to choose a new password is on its way. It works for
          one hour.
        </p>
        <Link href="/sign-in" className={`mt-6 inline-block text-sm ${textLink}`}>
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <AuthForm
      title="Reset your password"
      intro="Enter your email and we’ll send a link to choose a new one."
      action="Send reset link"
      onSubmit={async ({ email }) => {
        await api("/auth/forgot-password", { method: "POST", body: { email } });
        setSentTo(email);
      }}
      footer={
        <Link href="/sign-in" className={textLink}>
          Back to sign in
        </Link>
      }
    >
      <Field label="Email" name="email" type="email" autoComplete="email" required autoFocus />
    </AuthForm>
  );
}
