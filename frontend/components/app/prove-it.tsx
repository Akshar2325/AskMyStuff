"use client";

import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { FormError, textLink } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { CodeField } from "@/components/ui/code-field";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { PasswordField } from "@/components/ui/field";
import { api, ApiError } from "@/lib/api";
import { useErrorText } from "@/lib/api-text";
import { askForPasskey, usePasskeySupport } from "@/lib/passkeys";
import type { Account, Security } from "@/lib/types";
import { VerifyFirst } from "./verify-first";

/** What the API can ask for before it makes a change. Each has its own window. */
const NEEDS = ["proof_needed", "verify_first"] as const;
type Need = (typeof NEEDS)[number];
type Waiting = { need: Need; resolve: () => void; reject: (reason: Error) => void };

/**
 * For changes to the security of an account. `guard` makes the request. If the API wants to know first
 * that it is really you, or that the address is yours, it opens that window, waits, and makes the
 * request again.
 */
export function useProof() {
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const guard = async <T,>(request: () => Promise<T>): Promise<T> => {
    for (;;) {
      try {
        return await request();
      } catch (error) {
        const need = NEEDS.find((code) => error instanceof ApiError && error.code === code);
        if (!need) throw error;
        await new Promise<void>((resolve, reject) => setWaiting({ need, resolve, reject }));
      }
    }
  };
  const proof = {
    need: waiting?.need,
    onProven: () => {
      waiting?.resolve();
      setWaiting(null);
    },
    onClose: () => {
      waiting?.reject(new ApiError(0, "nothing_changed"));
      setWaiting(null);
    },
  };
  return { guard, proof };
}

export function ProveIt({
  account,
  security,
  proof,
}: {
  account: Account;
  security: Security;
  proof: ReturnType<typeof useProof>["proof"];
}) {
  const t = useTranslations("security.prove");
  const supported = usePasskeySupport();
  const passkey = supported && security.passkeys.length > 0;
  const app = Boolean(security.app?.works);
  const password = account.has_password;
  if (proof.need === "verify_first")
    return (
      <VerifyFirst email={account.email} onVerified={proof.onProven} onClose={proof.onClose} />
    );
  return (
    <Dialog open={proof.need === "proof_needed"} onOpenChange={proof.onClose}>
      {password || app || passkey ? (
        <DialogContent title={t("title")} description={t("text")}>
          <Ways password={password} app={app} passkey={passkey} onProven={proof.onProven} />
        </DialogContent>
      ) : (
        <DialogContent title={t("googleTitle")} description={t("googleText")}>
          <div className="mt-6 flex justify-end">
            <Button asChild>
              {/* A full page load: the API sends the browser on to Google. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href={`/api/v1/auth/google?next=${encodeURIComponent("/app/settings#security")}`}>
                {t("google")}
              </a>
            </Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}

function Ways({
  password,
  app,
  passkey,
  onProven,
}: {
  password: boolean;
  app: boolean;
  passkey: boolean;
  onProven: () => void;
}) {
  const t = useTranslations("security.prove");
  const common = useTranslations("common");
  const errorText = useErrorText();
  const [byCode, setByCode] = useState(!password);
  const { mutate, isPending, error } = useMutation({
    mutationFn: (body: () => Promise<object> | object) =>
      Promise.resolve(body()).then((proof) =>
        api("/security/proof", { method: "POST", body: proof }),
      ),
    onSuccess: onProven,
  });
  return (
    <div className="mt-6 grid gap-5">
      {(password || app) && (
        <form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            const values = Object.fromEntries(new FormData(event.currentTarget));
            mutate(() => values);
          }}
        >
          {byCode ? (
            <CodeField key="code" label={t("code")} autoFocus />
          ) : (
            <PasswordField
              label={t("password")}
              name="password"
              autoComplete="current-password"
              required
              autoFocus
            />
          )}
          <Button type="submit" className="h-11" disabled={isPending}>
            {t("action")}
          </Button>
        </form>
      )}
      {passkey && (
        <Button
          variant={password || app ? "secondary" : "primary"}
          className="h-11"
          disabled={isPending}
          onClick={() =>
            mutate(async () => ({
              credential: await askForPasskey("/security/proof/passkey-options"),
            }))
          }
        >
          {common("usePasskey")}
        </Button>
      )}
      {error && <FormError key={error.message}>{errorText(error)}</FormError>}
      {password && app && (
        <button
          type="button"
          className={`justify-self-start text-sm ${textLink}`}
          onClick={() => setByCode(!byCode)}
        >
          {t(byCode ? "usePassword" : "useCode")}
        </button>
      )}
    </div>
  );
}
