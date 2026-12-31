"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { FormError, textLink } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { CodeField } from "@/components/ui/code-field";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { PasswordField } from "@/components/ui/field";
import { api, ApiError } from "@/lib/api";
import { askForPasskey, usePasskeySupport } from "@/lib/passkeys";
import type { Account, Security } from "@/lib/types";

type Waiting = { resolve: () => void; reject: (reason: Error) => void };

/**
 * For changes that need a fresh proof. `guard` makes the request. If the API wants to know first that
 * it is really you, it opens the window, waits, and makes the request again.
 */
export function useProof() {
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const guard = async <T,>(request: () => Promise<T>): Promise<T> => {
    try {
      return await request();
    } catch (error) {
      if (!(error instanceof ApiError && error.code === "proof_needed")) throw error;
    }
    await new Promise<void>((resolve, reject) => setWaiting({ resolve, reject }));
    return request();
  };
  const proof = {
    open: waiting !== null,
    onProven: () => {
      waiting?.resolve();
      setWaiting(null);
    },
    onClose: () => {
      waiting?.reject(new Error("Nothing was changed."));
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
  const supported = usePasskeySupport();
  const passkey = supported && security.passkeys.length > 0;
  const app = Boolean(security.app?.works);
  const password = account.has_password;
  return (
    <Dialog open={proof.open} onOpenChange={proof.onClose}>
      {password || app || passkey ? (
        <DialogContent
          title="Confirm it’s you"
          description="You signed in a while ago. Security settings only change for someone who can show it is still you."
        >
          <Ways password={password} app={app} passkey={passkey} onProven={proof.onProven} />
        </DialogContent>
      ) : (
        <DialogContent
          title="Sign in with Google again"
          description="You signed in a while ago. Security settings only change right after signing in. You’ll come back to this page."
        >
          <div className="mt-6 flex justify-end">
            <Button asChild>
              <a href={`/api/v1/auth/google?next=${encodeURIComponent("/app/settings#security")}`}>
                Continue with Google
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
            <CodeField key="code" label="Code from your app" autoFocus />
          ) : (
            <PasswordField
              label="Your password"
              name="password"
              autoComplete="current-password"
              required
              autoFocus
            />
          )}
          <Button type="submit" className="h-11" disabled={isPending}>
            Confirm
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
          Use a passkey
        </Button>
      )}
      {error && <FormError key={error.message}>{error.message}</FormError>}
      {password && app && (
        <button
          type="button"
          className={`justify-self-start text-sm ${textLink}`}
          onClick={() => setByCode(!byCode)}
        >
          {byCode ? "Use your password instead" : "Use a code from your app instead"}
        </button>
      )}
    </div>
  );
}
