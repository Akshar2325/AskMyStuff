"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/auth-form";
import { CodeInput } from "@/components/code-input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/misc";
import { Resend } from "@/components/verify-email";
import { api, ApiError } from "@/lib/api";
import { useErrorText } from "@/lib/api-text";
import { keys } from "@/lib/queries";
import type { EmailCheck } from "@/lib/types";

const START = "/auth/verify-email/start";

/** For an account whose address was never checked. It sends the code by itself when it opens. */
export function VerifyFirst({
  email,
  onVerified,
  onClose,
}: {
  email: string;
  onVerified: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("security.verifyFirst");
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent title={t("title")} description={t("text", { email })}>
        <Code onVerified={onVerified} />
      </DialogContent>
    </Dialog>
  );
}

function Code({ onVerified }: { onVerified: () => void }) {
  const t = useTranslations();
  const errorText = useErrorText();
  const client = useQueryClient();
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const started = useRef(false);

  const send = useMutation({
    mutationFn: () => api<EmailCheck>(START, { method: "POST" }),
    onSuccess: (check) => {
      client.setQueryData(keys.emailCheck, check);
      setSent(true);
    },
    onError: async (error) => {
      const reason = error instanceof ApiError ? error.code : "";
      if (reason === "already_verified") return onVerified(); // in another tab
      await client.invalidateQueries({ queryKey: keys.emailCheck });
      // The window was open a moment ago, and the code from then still counts.
      setSent(reason === "email_on_its_way");
    },
  });
  const check = useMutation({
    mutationFn: () => api("/auth/verify-email", { method: "POST", body: { code } }),
    onSuccess: onVerified,
    onError: (error) => {
      // A code that was refused has to be typed again. After a lost connection it is still good.
      if (!(error instanceof ApiError && error.status === 400)) return;
      setCode("");
      void client.invalidateQueries({ queryKey: keys.emailCheck });
    },
  });

  const { mutate: sendFirst } = send;
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    sendFirst();
  }, [sendFirst]);

  if (send.isPending || send.isIdle)
    return (
      <p role="status" className="mt-6 flex items-center gap-2 text-sm">
        <Spinner />
        {t("security.verifyFirst.sending")}
      </p>
    );
  return (
    <div className="mt-6">
      {sent ? (
        <form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!check.isPending) check.mutate();
          }}
        >
          <CodeInput
            label={t("verify.label")}
            value={code}
            onChange={setCode}
            readOnly={check.isPending}
          />
          {check.error && <FormError key={check.submittedAt}>{errorText(check.error)}</FormError>}
          <Button type="submit" className="h-11" disabled={check.isPending}>
            {check.isPending && <Spinner />}
            {t("verify.action")}
          </Button>
        </form>
      ) : (
        send.error && <FormError>{errorText(send.error)}</FormError>
      )}
      <Resend
        path={START}
        onSent={(fresh) => {
          client.setQueryData(keys.emailCheck, fresh);
          toast.success(t("verify.resent"));
          check.reset();
          setCode("");
          setSent(true);
        }}
      />
    </div>
  );
}
