"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  Brain,
  ChevronsUpDown,
  Files,
  LogOut,
  MoreHorizontal,
  Settings,
  SquarePen,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { groupByDay } from "@/lib/chat";
import { keys, useAction, useThreads } from "@/lib/queries";
import type { Account, ThreadSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/app/files", label: "Files", icon: Files },
  { href: "/app/memory", label: "Memory", icon: Brain },
];

const row =
  "flex h-9 items-center gap-2.5 rounded-sm px-2.5 text-sm text-ink transition-colors duration-150 hover:bg-ink/5";

export function Sidebar({ account, onNavigate }: { account: Account; onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <div className="flex h-full flex-col bg-surface-soft">
      <div className="flex h-16 shrink-0 items-center px-5">
        <Logo href="/app" className="text-base" />
      </div>
      <nav aria-label="App" className="grid gap-0.5 px-3" onClick={onNavigate}>
        <Link href="/app" className={cn(row, "mb-2 border border-hairline bg-canvas font-medium")}>
          <SquarePen className="size-4" strokeWidth={1.5} aria-hidden />
          New chat
        </Link>
        {NAV.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={path.startsWith(href) ? "page" : undefined}
            className={cn(row, "aria-[current]:bg-ink/8 aria-[current]:font-medium")}
          >
            <Icon className="size-4 text-quiet" strokeWidth={1.5} aria-hidden />
            {label}
          </Link>
        ))}
      </nav>
      <ThreadList path={path} onNavigate={onNavigate} />
      <AccountMenu account={account} />
    </div>
  );
}

function ThreadList({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  const { data: threads } = useThreads();
  return (
    <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-3 pb-4">
      {!threads && (
        <div className="grid gap-3 px-2.5 pt-4">
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-3/5" />
        </div>
      )}
      {threads?.length === 0 && (
        <p className="px-2.5 pt-4 text-sm text-quiet">Your chats will be listed here</p>
      )}
      {groupByDay(threads ?? []).map((group) => (
        <section key={group.label} className="pt-4">
          <h2 className="px-2.5 pb-1.5 text-xs font-medium text-quiet">{group.label}</h2>
          <ul className="grid grid-cols-1 gap-0.5">
            {group.items.map((thread) => (
              <ThreadRow
                key={thread.id}
                thread={thread}
                active={path === `/app/chat/${thread.id}`}
                onNavigate={onNavigate}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ThreadRow({
  thread,
  active,
  onNavigate,
}: {
  thread: ThreadSummary;
  active: boolean;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const remove = useAction(() => api(`/threads/${thread.id}`, { method: "DELETE" }), {
    refresh: [keys.threads],
    done: "Chat deleted",
  });
  return (
    <li className="group relative">
      <Link
        href={`/app/chat/${thread.id}`}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(row, "pr-9 aria-[current]:bg-ink/8 aria-[current]:font-medium")}
      >
        <span className="truncate">{thread.title}</span>
      </Link>
      <Menu>
        <MenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Options for ${thread.title}`}
            className="absolute top-1 right-1 size-7 focus-visible:opacity-100 data-[state=open]:opacity-100 md:opacity-0 md:group-hover:opacity-100"
          >
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem
            danger
            onSelect={() => {
              remove.mutate();
              if (active) router.push("/app");
            }}
          >
            <Trash2 strokeWidth={1.5} />
            Delete chat
          </MenuItem>
        </MenuContent>
      </Menu>
    </li>
  );
}

function AccountMenu({ account }: { account: Account }) {
  const router = useRouter();
  const signOut = useSignOut();
  return (
    <div className="border-t border-hairline p-3">
      <Menu>
        <MenuTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center gap-2.5 rounded-sm p-2 text-left transition-colors hover:bg-ink/5"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-mint text-sm font-medium text-ink">
              {account.name.charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-ink">{account.name}</span>
              <span className="block truncate text-xs text-quiet">{account.email}</span>
            </span>
            <ChevronsUpDown className="size-4 text-quiet" strokeWidth={1.5} aria-hidden />
          </button>
        </MenuTrigger>
        <MenuContent align="start" side="top" className="w-58">
          <MenuItem onSelect={() => router.push("/app/settings")}>
            <Settings strokeWidth={1.5} />
            Settings
          </MenuItem>
          <MenuItem onSelect={signOut}>
            <LogOut strokeWidth={1.5} />
            Sign out
          </MenuItem>
        </MenuContent>
      </Menu>
    </div>
  );
}

export function useSignOut() {
  const client = useQueryClient();
  const { mutate } = useAction(async () => {
    await api("/auth/sign-out", { method: "POST" });
    // A full page load, so nothing of this account stays in memory.
    client.clear();
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/");
  });
  return () => mutate();
}
