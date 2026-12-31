"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Mark } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { usePathname, useRouter } from "@/i18n/navigation";
import { ApiError } from "@/lib/api";
import { useErrorText } from "@/lib/api-text";
import { rememberFirstPage } from "@/lib/first-page";
import { useAccount } from "@/lib/queries";
import type { Account } from "@/lib/types";

/**
 * Shows its children only to a signed-in user. The API checks every request by itself, so this
 * is for a sensible page flow and not for security.
 */
export function Gate({
  from,
  children,
}: {
  /** Where to come back to after signing in, if the path alone is not enough. */
  from?: string;
  children: (account: Account) => React.ReactNode;
}) {
  const { data: account, error, refetch } = useAccount();
  const t = useTranslations();
  const errorText = useErrorText();
  const router = useRouter();
  const pathname = usePathname();
  const path = from ?? pathname;
  const signedOut = error instanceof ApiError && error.status === 401;
  const waiting = !signedOut && account?.email_check_due;

  useEffect(() => {
    if (signedOut) {
      rememberFirstPage(path);
      router.replace(`/sign-in?next=${encodeURIComponent(path)}`);
    } else if (waiting) router.replace("/verify-email");
  }, [signedOut, waiting, path, router]);

  // An expired session shows up as a 401 on refetch, while the old account is still cached.
  if (account && !signedOut && !waiting) return children(account);
  return (
    <div className="grid min-h-dvh place-items-center p-6 text-center">
      {error && !signedOut ? (
        <div role="alert">
          <p className="text-title-lg text-ink">{t("common.serverDown")}</p>
          <p className="mt-2">{errorText(error)}</p>
          <Button className="mt-6" onClick={() => refetch()}>
            {t("common.tryAgain")}
          </Button>
        </div>
      ) : (
        <div role="status">
          <Mark className="mx-auto h-10 w-8 text-ink" />
          <span className="sr-only">{t("common.loading")}</span>
        </div>
      )}
    </div>
  );
}
