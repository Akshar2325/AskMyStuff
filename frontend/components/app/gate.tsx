"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Mark } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { useAccount } from "@/lib/queries";
import type { Account } from "@/lib/types";

/**
 * Shows its children only to a signed-in user. The API checks every request by itself, so this
 * is for a sensible page flow and not for security.
 */
export function Gate({ children }: { children: (account: Account) => React.ReactNode }) {
  const { data: account, error, refetch } = useAccount();
  const router = useRouter();
  const path = usePathname();
  const signedOut = error instanceof ApiError && error.status === 401;
  const waiting = !signedOut && account?.email_check_due;

  useEffect(() => {
    if (signedOut) router.replace(`/sign-in?next=${encodeURIComponent(path)}`);
    else if (waiting) router.replace("/verify-email");
  }, [signedOut, waiting, path, router]);

  // An expired session shows up as a 401 on refetch, while the old account is still cached.
  if (account && !signedOut && !waiting) return children(account);
  return (
    <div className="grid min-h-dvh place-items-center p-6 text-center">
      {error && !signedOut ? (
        <div role="alert">
          <p className="text-title-lg text-ink">The server isn’t answering</p>
          <p className="mt-2">{error.message}</p>
          <Button className="mt-6" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <div role="status">
          <Mark className="mx-auto h-10 w-8 text-ink" />
          <span className="sr-only">Loading</span>
        </div>
      )}
    </div>
  );
}
