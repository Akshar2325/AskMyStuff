"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { AuthForm, textLink } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import { api, ApiError } from "@/lib/api";

/**
 * The button of an email about a change leads here. Mail scanners open links too, so nothing happens
 * before someone presses the button on this page.
 */
export default function NotMePage() {
  const t = useTranslations("notMe");
  const router = useRouter();
  const client = useQueryClient();
  const token = useSearchParams().get("token");
  const [over, setOver] = useState(!token);

  if (over)
    return (
      <div role="alert">
        <h1 className="text-display-md">{t("dead.title")}</h1>
        <p className="mt-3 leading-relaxed">{t("dead.text")}</p>
        <Button asChild size="lg" className="mt-8">
          <Link href="/forgot-password">{t("dead.action")}</Link>
        </Button>
      </div>
    );
  return (
    <AuthForm
      title={t("title")}
      intro={t("text")}
      action={t("action")}
      onSubmit={async () => {
        try {
          await api("/auth/not-me", { method: "POST", body: { token } });
        } catch (error) {
          if (error instanceof ApiError && error.code === "notice_over") return setOver(true);
          throw error;
        }
        // This browser was signed out as well.
        client.clear();
        router.push("/reset-password?why=not-me");
      }}
      footer={t.rich("itWasMe", {
        link: (text) => (
          <Link href="/app" className={textLink}>
            {text}
          </Link>
        ),
      })}
    />
  );
}
