"use client";

import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { install, useInstallState } from "@/lib/install";

const DEVICES = ["iphone", "android", "computer", "mac"] as const;

/** Installs right away where the browser allows it, and explains how everywhere else. */
export function InstallButton(props: React.ComponentProps<typeof Button>) {
  const state = useInstallState();
  const t = useTranslations("install");
  if (state === "installed") return null;
  const label = (
    <>
      <Download strokeWidth={1.5} />
      {t("action")}
    </>
  );
  if (state === "ready") {
    return (
      <Button {...props} onClick={install}>
        {label}
      </Button>
    );
  }
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button {...props}>{label}</Button>
      </DialogTrigger>
      <DialogContent title={t("title")} description={t("text")}>
        <dl className="mt-6 divide-y divide-hairline border-t border-hairline text-sm">
          {DEVICES.map((device) => (
            <div key={device} className="grid gap-1 py-3 sm:grid-cols-[9rem_1fr]">
              <dt className="font-medium text-ink">{t(`${device}.where`)}</dt>
              <dd>{t(`${device}.how`)}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
