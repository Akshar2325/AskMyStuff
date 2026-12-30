"use client";

import { Menu as MenuIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import type { Account } from "@/lib/types";
import { Gate } from "./gate";
import { Sidebar } from "./sidebar";

export function Shell({ children }: { children: React.ReactNode }) {
  return <Gate>{(account) => <Frame account={account}>{children}</Frame>}</Gate>;
}

function Frame({ account, children }: { account: Account; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (!account.onboarded) router.replace("/onboarding");
  }, [account.onboarded, router]);
  if (!account.onboarded) return null;

  return (
    <div className="flex h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-sm bg-ink px-3 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <aside className="hidden w-66 shrink-0 border-r border-hairline md:block">
        <Sidebar account={account} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-hairline px-3 md:hidden">
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Open menu">
                <MenuIcon className="!size-5" />
              </Button>
            </DialogTrigger>
            <DialogContent title="Menu" side="left">
              <Sidebar account={account} onNavigate={() => setOpen(false)} />
            </DialogContent>
          </Dialog>
          <Logo href="/app" className="text-base" />
        </header>
        <main id="main" className="min-h-0 flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}

/** Width, padding and heading shared by Files, Memory and Settings. */
export function Page({
  title,
  intro,
  action,
  children,
}: {
  title: string;
  intro?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8 sm:py-12">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-display-md break-words">{title}</h1>
            {intro && <div className="mt-2 max-w-xl leading-relaxed">{intro}</div>}
          </div>
          {action}
        </div>
        <div className="mt-8">{children}</div>
      </div>
    </div>
  );
}
