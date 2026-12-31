"use client";

import { browserSupportsWebAuthnAutofill, WebAuthnAbortService } from "@simplewebauthn/browser";
import { useMutation } from "@tanstack/react-query";
import { Fingerprint } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useState } from "react";
import { FormError } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { useErrorText } from "@/lib/api-text";
import { askForPasskey, checkPasskey, signInWithPasskey, usePasskeySupport } from "@/lib/passkeys";
import { useSignInAnswer } from "@/lib/signed-in";

/** The API forgets a challenge after ten minutes, so the email field gets a new one before that. */
const RENEW = 9 * 60_000;
/** When the field could not get one, for example because the server was asleep. */
const RETRY = 30_000;
const PATH = "/auth/passkey-options";

/** A button, and passkeys in the browser's own list under the email field. */
export function PasskeySignIn({ next }: { next: string }) {
  const t = useTranslations("common");
  const errorText = useErrorText();
  const supported = usePasskeySupport();
  const follow = useSignInAnswer(next);
  const [round, setRound] = useState(0);
  const [refused, setRefused] = useState<Error | null>(null);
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
    const again = () => setRound((current) => current + 1);
    let renew = setTimeout(again, RENEW);
    const wait = async () => {
      if (!(await browserSupportsWebAuthnAutofill()) || leave.signal.aborted) return;
      let picked = false;
      try {
        const passkey = await askForPasskey(PATH, { autofill: leave.signal });
        picked = true;
        filled(await checkPasskey(passkey));
      } catch (problem) {
        if (leave.signal.aborted) return;
        if (picked) {
          // Someone chose a passkey here, so they hear what went wrong and can choose it again.
          setRefused(problem as Error);
          again();
        } else {
          // Nobody did anything yet, so nobody needs to know.
          clearTimeout(renew);
          renew = setTimeout(again, RETRY);
        }
      }
    };
    void wait();
    return () => {
      clearTimeout(renew);
      leave.abort();
      WebAuthnAbortService.cancelCeremony();
    };
  }, [waiting, round]);

  if (!supported) return null;
  const problem = error ?? refused;
  return (
    <div className="enter mt-3 grid gap-5">
      <Button
        variant="secondary"
        size="lg"
        disabled={isPending || isSuccess}
        onClick={() => mutate()}
      >
        {isPending ? <Spinner /> : <Fingerprint strokeWidth={1.5} />}
        {t("usePasskey")}
      </Button>
      {problem && <FormError>{errorText(problem)}</FormError>}
    </div>
  );
}
