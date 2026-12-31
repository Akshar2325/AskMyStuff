"use client";

import { browserSupportsWebAuthnAutofill, WebAuthnAbortService } from "@simplewebauthn/browser";
import { useMutation } from "@tanstack/react-query";
import { Fingerprint } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { FormError } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { ApiError } from "@/lib/api";
import { signInWithPasskey, usePasskeySupport } from "@/lib/passkeys";
import { useSignInAnswer } from "@/lib/signed-in";

/** The API forgets a challenge after ten minutes, so the email field gets a new one before that. */
const RENEW = 9 * 60_000;
const PATH = "/auth/passkey-options";

/** A button, and passkeys in the browser's own list under the email field. */
export function PasskeySignIn({ next }: { next: string }) {
  const supported = usePasskeySupport();
  const follow = useSignInAnswer(next);
  const [round, setRound] = useState(0);
  const [refused, setRefused] = useState<string | null>(null);
  const { mutate, isPending, isSuccess, error } = useMutation({
    mutationFn: () => signInWithPasskey(PATH),
    onMutate: () => setRefused(null),
    onSuccess: follow,
  });
  const filled = useEffectEvent(follow);

  // A browser waits for one passkey at a time, so the field steps aside for the button.
  const waiting = supported && !isPending && !isSuccess;
  useEffect(() => {
    if (!waiting) return;
    const leave = new AbortController();
    const wait = async () => {
      if (!(await browserSupportsWebAuthnAutofill()) || leave.signal.aborted) return;
      try {
        filled(await signInWithPasskey(PATH, { autofill: leave.signal }));
      } catch (problem) {
        // Someone picked a passkey that the API did not accept. Anything else goes unnoticed.
        if (leave.signal.aborted || !(problem instanceof ApiError && problem.status === 401))
          return;
        setRefused(problem.message);
        setRound((current) => current + 1);
      }
    };
    void wait();
    const renew = setTimeout(() => setRound((current) => current + 1), RENEW);
    return () => {
      clearTimeout(renew);
      leave.abort();
      WebAuthnAbortService.cancelCeremony();
    };
  }, [waiting, round]);

  if (!supported) return null;
  const problem = error?.message ?? refused;
  return (
    <div className="enter mt-3 grid gap-5">
      <Button
        variant="secondary"
        size="lg"
        disabled={isPending || isSuccess}
        onClick={() => mutate()}
      >
        {isPending ? <Spinner /> : <Fingerprint strokeWidth={1.5} />}
        Use a passkey
      </Button>
      {problem && <FormError>{problem}</FormError>}
    </div>
  );
}
