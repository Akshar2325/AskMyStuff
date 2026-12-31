"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  Brain,
  ChevronsUpDown,
  Download,
  Files,
  Folder,
  Link2,
  LogOut,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  SquarePen,
  ThumbsUp,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Logo, Mark } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Skeleton, Tip } from "@/components/ui/misc";
import { pathIn } from "@/i18n/languages";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { groupByDay } from "@/lib/chat";
import { NAME } from "@/lib/content";
import { rememberName } from "@/lib/known-name";
import { keys, useAction, useProjects, useShares, useThreads } from "@/lib/queries";
import type { Account, ThreadSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { NameForm, NewProject } from "./project-dialogs";

const NAV = [
  { href: "/app/files", label: "files", icon: Files },
  { href: "/app/memory", label: "memory", icon: Brain },
] as const;

const row =
  "flex h-9 items-center gap-2.5 rounded-sm px-2.5 text-sm text-ink transition-colors duration-150 hover:bg-ink/5";

export function Sidebar({
  account,
  onSearch,
  shortcut,
  onNavigate,
}: {
  account: Account;
  onSearch: () => void;
  /** The keys that open the search, where there is a keyboard. */
  shortcut?: string;
  onNavigate?: () => void;
}) {
  const t = useTranslations("shell");
  const path = usePathname();
  return (
    <div className="flex h-full flex-col bg-surface-soft">
      {/* On a wide screen the button that closes the sidebar sits at the right end. */}
      <div className="flex h-16 shrink-0 items-center justify-between pr-3 pl-5 md:pr-12">
        <Logo href="/app" className="text-base" />
        <ThemeToggle />
      </div>
      <nav aria-label={t("label")} className="grid gap-0.5 px-3" onClick={onNavigate}>
        <Link href="/app" className={cn(row, "mb-2 border border-hairline bg-canvas font-medium")}>
          <SquarePen className="size-4" strokeWidth={1.5} aria-hidden />
          {t("newChat")}
        </Link>
        <button type="button" onClick={onSearch} className={row}>
          <Search className="size-4 text-quiet" strokeWidth={1.5} aria-hidden />
          {t("search.title")}
          {shortcut && (
            <kbd aria-hidden className="ml-auto font-sans text-xs text-quiet">
              {shortcut}
            </kbd>
          )}
        </button>
        {NAV.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={path.startsWith(href) ? "page" : undefined}
            className={cn(row, "aria-[current]:bg-ink/8 aria-[current]:font-medium")}
          >
            <Icon className="size-4 text-quiet" strokeWidth={1.5} aria-hidden />
            {t(label)}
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
export function Rail({ account, onSearch }: { account: Account; onSearch: () => void }) {
  const t = useTranslations("shell");
  const path = usePathname();
  const { data: projects = [] } = useProjects();
  const { data: threads = [] } = useThreads();
  return (
    <div className="flex h-full flex-col items-center">
      <Tip label={NAME} side="right">
        <Link
          href="/app"
          aria-label={NAME}
          className="grid h-16 w-9 shrink-0 place-items-center text-ink"
        >
          <Mark />
        </Link>
      </Tip>
      <nav aria-label={t("label")} className="mt-11 grid gap-1">
        <RailLink
          href="/app"
          label={t("newChat")}
          icon={SquarePen}
          className="border border-hairline"
        />
        <Tip label={t("search.title")} side="right">
          <Button variant="ghost" size="icon" aria-label={t("search.title")} onClick={onSearch}>
            <Search strokeWidth={1.5} aria-hidden />
          </Button>
        </Tip>
        {NAV.map((item) => (
          <RailLink
            key={item.href}
            {...item}
            label={t(item.label)}
            current={path.startsWith(item.href)}
          />
        ))}
        <RailMenu
          label={t("projects")}
          icon={Folder}
          items={projects.map(({ id, name }) => ({ href: `/app/projects/${id}`, label: name }))}
        />
        <RailMenu
          label={t("recentChats")}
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
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  current?: boolean;
  className?: string;
}) {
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
  icon: LucideIcon;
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
  const t = useTranslations("shell");
  const newProject = useTranslations("projects");
  const { data: projects } = useProjects();
  const { data: threads } = useThreads();
  const byProject = Map.groupBy(threads ?? [], (thread) => thread.project_id);
  return (
    <section>
      <div className="flex items-center justify-between pl-2.5">
        <h2 className="text-xs font-medium text-quiet">{t("projects")}</h2>
        <NewProject onCreated={onNavigate}>
          <Button variant="ghost" size="icon" className="size-7" aria-label={newProject("new")}>
            <Plus strokeWidth={1.5} />
          </Button>
        </NewProject>
      </div>
      {projects?.length === 0 && (
        <p className="px-2.5 pt-1 text-sm text-quiet">{t("noProjects")}</p>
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
                <span className="text-xs text-quiet tabular-nums" title={t("files")}>
                  {project.files}
                </span>
              </Link>
              {chats.length > 0 && (
                <ul
                  aria-label={t("chatsIn", { project: project.name })}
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
  const t = useTranslations("shell");
  const { data } = useThreads();
  const threads = data?.filter((thread) => !thread.project_id);
  const pinned = threads?.filter((thread) => thread.pinned) ?? [];
  const groups = [
    ...(pinned.length ? [{ label: "pinned" as const, items: pinned }] : []),
    ...groupByDay(threads?.filter((thread) => !thread.pinned) ?? []),
  ];
  return (
    <div className="mt-2">
      {!threads && (
        <div className="grid gap-3 px-2.5 pt-4">
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-3/5" />
        </div>
      )}
      {groups.map((group) => (
        <section key={group.label} className="pt-4">
          <h2 className="px-2.5 pb-1.5 text-xs font-medium text-quiet">{t(group.label)}</h2>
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
  const t = useTranslations("shell");
  const common = useTranslations("common");
  const router = useRouter();
  const remove = useAction(() => api(`/threads/${thread.id}`, { method: "DELETE" }), {
    refresh: [keys.threads, keys.projects],
    done: t("chatDeleted"),
  });
  const change = useAction(
    (body: { title?: string; pinned?: boolean }) =>
      api(`/threads/${thread.id}`, { method: "PATCH", body }),
    { refresh: [keys.threads] },
  );
  const [renaming, setRenaming] = useState(false);
  const shared = useShares().data?.some((share) => share.thread_id === thread.id);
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
        {thread.pinned && (
          <Pin
            className="size-3 shrink-0 fill-current text-quiet"
            role="img"
            aria-label={t("pinned")}
          />
        )}
        {shared && (
          <Link2 className="size-3 shrink-0 text-quiet" role="img" aria-label={t("shared")} />
        )}
      </Link>
      <Menu>
        <MenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("options", { name: thread.title })}
            className="absolute top-1 right-1 size-7 focus-visible:opacity-100 data-[state=open]:opacity-100 md:opacity-0 md:group-hover:opacity-100"
          >
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem onSelect={() => setRenaming(true)}>
            <Pencil strokeWidth={1.5} />
            {common("rename")}
          </MenuItem>
          <MenuItem onSelect={() => change.mutate({ pinned: !thread.pinned })}>
            {thread.pinned ? <PinOff strokeWidth={1.5} /> : <Pin strokeWidth={1.5} />}
            {t(thread.pinned ? "unpin" : "pin")}
          </MenuItem>
          <MenuItem asChild>
            <a href={`/api/v1/threads/${thread.id}/export`} download>
              <Download strokeWidth={1.5} />
              {t("export")}
            </a>
          </MenuItem>
          <MenuItem
            danger
            onSelect={() => {
              remove.mutate();
              if (active)
                router.push(thread.project_id ? `/app/projects/${thread.project_id}` : "/app");
            }}
          >
            <Trash2 strokeWidth={1.5} />
            {t("deleteChat")}
          </MenuItem>
        </MenuContent>
      </Menu>
      <Dialog open={renaming} onOpenChange={setRenaming}>
        <DialogContent title={t("renameChat")}>
          <NameForm
            name={thread.title}
            placeholder={t("chatExample")}
            action={common("rename")}
            onSubmit={(title) => {
              setRenaming(false);
              change.mutate({ title });
            }}
          />
        </DialogContent>
      </Dialog>
    </li>
  );
}

function AccountMenu({ account, small }: { account: Account; small?: boolean }) {
  const t = useTranslations("shell");
  const router = useRouter();
  const signOut = useSignOut();
  return (
    <div className={small ? undefined : "border-t border-hairline p-3"}>
      <Menu>
        <MenuTrigger asChild>
          <button
            type="button"
            aria-label={small ? t("account", { name: account.name }) : undefined}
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
            {t("settings")}
          </MenuItem>
          {account.is_admin && (
            <MenuItem onSelect={() => router.push("/app/feedback")}>
              <ThumbsUp strokeWidth={1.5} />
              {t("feedback")}
            </MenuItem>
          )}
          <MenuItem onSelect={signOut}>
            <LogOut strokeWidth={1.5} />
            {t("signOut")}
          </MenuItem>
        </MenuContent>
      </Menu>
    </div>
  );
}

export function useSignOut() {
  const client = useQueryClient();
  const language = useLocale();
  const { mutate } = useAction(async () => {
    await api("/auth/sign-out", { method: "POST" });
    // A full page load, so nothing of this account stays in memory.
    client.clear();
    rememberName(null);
    window.location.assign(pathIn(language, "/"));
  });
  return () => mutate();
}
