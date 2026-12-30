"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { install, useInstallState } from "@/lib/install";

const STEPS = [
  { where: "iPhone or iPad", how: "In Safari, tap Share, then “Add to Home Screen”." },
  {
    where: "Android",
    how: "In Chrome, open the menu, then “Install app” or “Add to Home screen”.",
  },
  { where: "Computer", how: "In Chrome or Edge, use the install icon in the address bar." },
  { where: "Mac with Safari", how: "Open the File menu, then “Add to Dock”." },
];

/** Installs right away where the browser allows it, and explains how everywhere else. */
export function InstallButton(props: React.ComponentProps<typeof Button>) {
  const state = useInstallState();
  if (state === "installed") return null;
  const label = (
    <>
      <Download strokeWidth={1.5} />
      Install app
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
      <DialogContent
        title="Install AskMyStuff"
        description="It opens in its own window, like any other app. There is no app store and no download."
      >
        <dl className="mt-6 divide-y divide-hairline border-t border-hairline text-sm">
          {STEPS.map((step) => (
            <div key={step.where} className="grid gap-1 py-3 sm:grid-cols-[9rem_1fr]">
              <dt className="font-medium text-ink">{step.where}</dt>
              <dd>{step.how}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
