"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  Brain,
  ChevronsUpDown,
  Files,
  Folder,
  LogOut,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Settings,
  SquarePen,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Logo, Mark } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Skeleton, Tip } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { groupByDay } from "@/lib/chat";
import { rememberName } from "@/lib/known-name";
import { keys, useAction, useProjects, useThreads } from "@/lib/queries";
import type { Account, ThreadSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { NewProject } from "./project-dialogs";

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
      {/* On a wide screen the button that closes the sidebar sits at the right end. */}
      <div className="flex h-16 shrink-0 items-center justify-between pr-3 pl-5 md:pr-12">
        <Logo href="/app" className="text-base" />
        <ThemeToggle />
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
      <div className="mt-4 min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 pb-4">
        <ProjectList path={path} onNavigate={onNavigate} />
        <ThreadList path={path} onNavigate={onNavigate} />
      </div>
      <AccountMenu account={account} />
    </div>
  );
}

const RECENT = 10;

/** What stays of the sidebar when it is closed. The button that opens it is under the logo. */
export function Rail({ account }: { account: Account }) {
  const path = usePathname();
  const { data: projects = [] } = useProjects();
  const { data: threads = [] } = useThreads();
  return (
    <div className="flex h-full flex-col items-center">
      <Tip label="AskMyStuff" side="right">
        <Link
          href="/app"
          aria-label="AskMyStuff"
          className="grid h-16 w-9 shrink-0 place-items-center text-ink"
        >
          <Mark />
        </Link>
      </Tip>
      <nav aria-label="App" className="mt-11 grid gap-1">
        <RailLink
          href="/app"
          label="New chat"
          icon={SquarePen}
          className="border border-hairline"
        />
        {NAV.map((item) => (
          <RailLink key={item.href} {...item} current={path.startsWith(item.href)} />
        ))}
        <RailMenu
          label="Projects"
          icon={Folder}
          items={projects.map(({ id, name }) => ({ href: `/app/projects/${id}`, label: name }))}
        />
        <RailMenu
          label="Recent chats"
          icon={MessageCircle}
          items={threads
            .slice(0, RECENT)
            .map(({ id, title }) => ({ href: `/app/chat/${id}`, label: title }))}
        />
      </nav>
      <div className="mt-auto grid justify-items-center gap-1 pb-3">
        <ThemeToggle />
        <AccountMenu account={account} small />
      </div>
    </div>
  );
}

function RailLink({
  href,
  label,
  icon: Icon,
  current,
  className,
}: (typeof NAV)[number] & { current?: boolean; className?: string }) {
  return (
    <Tip label={label} side="right">
      <Button
        asChild
        variant="ghost"
        size="icon"
        className={cn("aria-[current]:bg-ink/8 aria-[current]:text-ink", className)}
      >
        <Link href={href} aria-label={label} aria-current={current ? "page" : undefined}>
          <Icon strokeWidth={1.5} aria-hidden />
        </Link>
      </Button>
    </Tip>
  );
}

function RailMenu({
  label,
  icon: Icon,
  items,
}: {
  label: string;
  icon: typeof Folder;
  items: { href: string; label: string }[];
}) {
  const router = useRouter();
  if (!items.length) return null;
  return (
    <Menu>
      <Tip label={label} side="right">
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={label}>
            <Icon strokeWidth={1.5} aria-hidden />
          </Button>
        </MenuTrigger>
      </Tip>
      <MenuContent side="right" align="start" className="max-h-80 w-64 overflow-y-auto">
        {items.map((item) => (
          <MenuItem key={item.href} onSelect={() => router.push(item.href)}>
            <span className="truncate">{item.label}</span>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

function ProjectList({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  const { data: projects } = useProjects();
  const { data: threads } = useThreads();
  const byProject = Map.groupBy(threads ?? [], (thread) => thread.project_id);
  return (
    <section>
      <div className="flex items-center justify-between pl-2.5">
        <h2 className="text-xs font-medium text-quiet">Projects</h2>
        <NewProject onCreated={onNavigate}>
          <Button variant="ghost" size="icon" className="size-7" aria-label="New project">
            <Plus strokeWidth={1.5} />
          </Button>
        </NewProject>
      </div>
      {projects?.length === 0 && (
        <p className="px-2.5 pt-1 text-sm text-quiet">Keep files and chats of one topic together</p>
      )}
      <ul className="stagger mt-1 grid grid-cols-1 gap-0.5">
        {projects?.map((project) => {
          const projectPath = `/app/projects/${project.id}`;
          const chats = byProject.get(project.id) ?? [];
          const here =
            path === projectPath || chats.some((chat) => path === `/app/chat/${chat.id}`);
          return (
            <li key={project.id}>
              <Link
                href={projectPath}
                onClick={onNavigate}
                aria-current={path === projectPath ? "page" : undefined}
                className={cn(row, here && "bg-ink/8 font-medium")}
              >
                <Folder className="size-4 shrink-0 text-quiet" strokeWidth={1.5} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{project.name}</span>
                <span className="text-xs text-quiet tabular-nums" title="Files">
                  {project.files}
                </span>
              </Link>
              {chats.length > 0 && (
                <ul
                  aria-label={`Chats in ${project.name}`}
                  className="mt-0.5 mb-1 ml-6 grid grid-cols-1 gap-0.5"
                >
                  {chats.map((thread) => (
                    <ThreadRow
                      key={thread.id}
                      thread={thread}
                      active={path === `/app/chat/${thread.id}`}
                      onNavigate={onNavigate}
                    />
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ThreadList({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  const { data } = useThreads();
  const threads = data?.filter((thread) => !thread.project_id);
  return (
    <div className="mt-2">
      {!threads && (
        <div className="grid gap-3 px-2.5 pt-4">
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-3/5" />
        </div>
      )}
      {groupByDay(threads ?? []).map((group) => (
        <section key={group.label} className="pt-4">
          <h2 className="px-2.5 pb-1.5 text-xs font-medium text-quiet">{group.label}</h2>
          <ul className="stagger grid grid-cols-1 gap-0.5">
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
    refresh: [keys.threads, keys.projects],
    done: "Chat deleted",
  });
  return (
    <li className="group relative min-w-0">
      <Link
        href={`/app/chat/${thread.id}`}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(row, "pr-9 aria-[current]:bg-ink/8 aria-[current]:font-medium")}
      >
        <span className="min-w-0 truncate" title={thread.title}>
          {thread.title}
        </span>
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
              if (active)
                router.push(thread.project_id ? `/app/projects/${thread.project_id}` : "/app");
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

function AccountMenu({ account, small }: { account: Account; small?: boolean }) {
  const router = useRouter();
  const signOut = useSignOut();
  return (
    <div className={small ? undefined : "border-t border-hairline p-3"}>
      <Menu>
        <MenuTrigger asChild>
          <button
            type="button"
            aria-label={small ? `Account of ${account.name}` : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-sm text-left transition-colors hover:bg-ink/5",
              small ? "p-0.5" : "w-full p-2",
            )}
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-mint text-sm font-medium text-ink">
              {account.name.charAt(0).toUpperCase()}
            </span>
            {!small && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">
                    {account.name}
                  </span>
                  <span className="block truncate text-xs text-quiet">{account.email}</span>
                </span>
                <ChevronsUpDown className="size-4 text-quiet" strokeWidth={1.5} aria-hidden />
              </>
            )}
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
    rememberName(null);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/");
  });
  return () => mutate();
}
