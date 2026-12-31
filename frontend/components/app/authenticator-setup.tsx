"use client";

import { useMutation } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useRef, useState } from "react";
import { encode } from "uqr";
import { FormError, textLink } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { CodeField } from "@/components/ui/code-field";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { useErrorText } from "@/lib/api-text";

export type AppSetup = { secret: string; link: string; setup: string };

/** Scan, then type a code to prove that it worked. Nothing is turned on before that. */
export function AuthenticatorSetup({
  app,
  onDone,
  onClose,
}: {
  app: AppSetup;
  /** Backup codes come only with the first method. */
  onDone: (backupCodes: string[] | null) => void;
  onClose: () => void;
}) {
  const t = useTranslations("security.setup");
  const common = useTranslations("common");
  const errorText = useErrorText();
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const { mutate, isPending, error } = useMutation({
    mutationFn: (code: string) =>
      api<{ backup_codes: string[] | null }>("/security/app/confirm", {
        method: "POST",
        body: { setup: app.setup, code },
      }),
    onSuccess: ({ backup_codes }) => onDone(backup_codes),
    onError: () => field.current?.select(),
  });
  const groups = app.secret.match(/.{1,4}/g)!.join(" ");

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        title={t("title")}
        description={t("text")}
        className="top-[max(16px,8vh)] max-h-[88vh]"
      >
        <ol className="mt-6 grid gap-6">
          <li>
            <h3 className="font-medium text-ink">{t("scan")}</h3>
            <div className="mt-3 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
              <QrCode text={app.link} />
              <div className="grid w-full min-w-0 gap-2 text-sm">
                {/* On a phone there is no second screen to scan from. */}
                <a href={app.link} className={`hidden pointer-coarse:inline ${textLink}`}>
                  {t("openHere")}
                </a>
                <p>{t("noScan")}</p>
                <p className="font-medium tracking-wide break-words text-ink tabular-nums">
                  {groups}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="justify-self-start"
                  onClick={async () => {
                    await navigator.clipboard.writeText(app.secret);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  }}
                >
                  {copied ? (
                    <Check className="pop text-success" strokeWidth={2} />
                  ) : (
                    <Copy strokeWidth={1.5} />
                  )}
                  {t(copied ? "copied" : "copy")}
                </Button>
              </div>
            </div>
          </li>
          <li>
            <h3 className="font-medium text-ink">{t("type")}</h3>
            <form
              className="mt-3 grid gap-5"
              onSubmit={(event) => {
                event.preventDefault();
                mutate(String(new FormData(event.currentTarget).get("code")));
              }}
            >
              <CodeField ref={field} />
              {error && <FormError key={error.message}>{errorText(error)}</FormError>}
              <div className="flex justify-end gap-2">
                <DialogClose asChild>
                  <Button variant="secondary">{common("cancel")}</Button>
                </DialogClose>
                <Button type="submit" disabled={isPending}>
                  {t("action")}
                </Button>
              </div>
            </form>
          </li>
        </ol>
      </DialogContent>
    </Dialog>
  );
}

/** Drawn here in the browser. The key in it is never sent to a service that makes images. */
function QrCode({ text }: { text: string }) {
  const t = useTranslations("security.setup");
  const { size, path } = useMemo(() => {
    const { size, data } = encode(text, { ecc: "M", border: 2 });
    const path = data
      .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")))
      .join("");
    return { size, path };
  }, [text]);
  return (
    <svg
      data-theme="light"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={t("qr")}
      className="size-44 shrink-0 rounded-sm border border-hairline bg-paper text-ink"
    >
      <path d={path} fill="currentColor" />
    </svg>
  );
}
