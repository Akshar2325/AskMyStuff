"use client";

import { Menu as MenuIcon, PanelLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Tip } from "@/components/ui/misc";
import { useRouter } from "@/i18n/navigation";
import type { Account } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Gate } from "./gate";
import { SearchChats } from "./search-chats";
import { Rail, Sidebar } from "./sidebar";

const SIDEBAR_WIDTH = "askmystuff.sidebarWidth";
const SIDEBAR_CLOSED = "askmystuff.sidebarClosed";
const DEFAULT_WIDTH = 16.5;
const MIN_WIDTH = 13;
const MAX_WIDTH = 26;

function limitWidth(width: number) {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width));
}

function readSidebarWidth() {
  try {
    const width = Number(window.localStorage.getItem(SIDEBAR_WIDTH));
    return Number.isFinite(width) && width > 0 ? limitWidth(width) : DEFAULT_WIDTH;
  } catch {
    return DEFAULT_WIDTH;
  }
}

function readSidebarClosed() {
  try {
    return window.localStorage.getItem(SIDEBAR_CLOSED) === "true";
  } catch {
    return false;
  }
}

export function Shell({ children }: { children: React.ReactNode }) {
  return <Gate>{(account) => <Frame account={account}>{children}</Frame>}</Gate>;
}

function Frame({ account, children }: { account: Account; children: React.ReactNode }) {
  const t = useTranslations("shell");
  const common = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [width, setWidth] = useState(readSidebarWidth);
  const [closed, setClosed] = useState(readSidebarClosed);
  const [searching, setSearching] = useState(false);
  const router = useRouter();

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_WIDTH, String(width));
    } catch {
      // Resizing still works when browser storage is disabled.
    }
  }, [width]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_CLOSED, String(closed));
    } catch {
      // Closing still works when browser storage is disabled.
    }
  }, [closed]);

  /** On a small screen the sidebar is a menu that opens over the page. */
  const toggleSidebar = useCallback(() => {
    if (window.matchMedia("(min-width: 48rem)").matches) setClosed((current) => !current);
    else setOpen((current) => !current);
  }, []);
  const search = useCallback(() => {
    setOpen(false);
    setSearching(true);
  }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((key !== "b" && key !== "k") || !(event.ctrlKey || event.metaKey)) return;
      if (event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (event.repeat) return;
      if (key === "b") toggleSidebar();
      else search();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [search, toggleSidebar]);

  useEffect(() => {
    if (!account.onboarded) router.replace("/onboarding");
  }, [account.onboarded, router]);
  if (!account.onboarded) return null;

  const toggleLabel = t(closed ? "openSidebar" : "closeSidebar");
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";

  return (
    <div className="flex h-dvh print:block print:h-auto">
      <a
        href="#main"
        className="sr-only z-50 rounded-sm bg-ink px-3 py-2 text-canvas focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {t("skip")}
      </a>
      <aside
        id="app-sidebar"
        className="relative hidden shrink-0 border-r border-hairline bg-surface-soft md:block print:hidden"
        style={{ width: closed ? "3.75rem" : `${width}rem` }}
      >
        <Tip
          label={t("withKeys", { label: toggleLabel, keys: `${modifier}B` })}
          side={closed ? "right" : undefined}
        >
          <Button
            variant="ghost"
            size="icon"
            className={cn("absolute right-3 z-10", closed ? "top-16" : "top-3.5")}
            aria-label={toggleLabel}
            aria-expanded={!closed}
            aria-keyshortcuts="Control+B Meta+B"
            onClick={toggleSidebar}
          >
            <PanelLeft strokeWidth={1.5} />
          </Button>
        </Tip>
        {closed ? (
          <Rail account={account} onSearch={search} />
        ) : (
          <>
            <Sidebar account={account} onSearch={search} shortcut={`${modifier}K`} />
            <div
              role="separator"
              tabIndex={0}
              aria-label={t("resize")}
              aria-controls="app-sidebar"
              aria-orientation="vertical"
              aria-valuemin={MIN_WIDTH}
              aria-valuemax={MAX_WIDTH}
              aria-valuenow={Math.round(width * 10) / 10}
              className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none select-none hover:bg-ink/15 focus-visible:bg-ink/15"
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0) return;
                event.preventDefault();
                event.currentTarget.focus();
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                const left = event.currentTarget.parentElement!.getBoundingClientRect().left;
                const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
                setWidth(limitWidth((event.clientX - left) / rem));
              }}
              onKeyDown={(event) => {
                const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
                if (step) {
                  event.preventDefault();
                  setWidth((current) => limitWidth(current + step));
                }
              }}
            />
          </>
        )}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-hairline px-3 md:hidden print:hidden">
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={common("openMenu")}>
                <MenuIcon className="!size-5" />
              </Button>
            </DialogTrigger>
            <DialogContent title={common("menu")} side="left">
              <Sidebar account={account} onSearch={search} onNavigate={() => setOpen(false)} />
            </DialogContent>
          </Dialog>
          <Logo href="/app" className="text-base" />
        </header>
        <main id="main" className="min-h-0 flex-1">
          {children}
        </main>
      </div>
      <SearchChats open={searching} onOpenChange={setSearching} />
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
        <div className="flex items-start justify-between gap-4">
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
