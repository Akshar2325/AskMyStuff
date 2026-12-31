"use client";

import { Menu as MenuIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { InstallButton } from "@/components/install-button";
import { LanguageMenu } from "@/components/language-switcher";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Link } from "@/i18n/navigation";
import { ApiError } from "@/lib/api";
import { useKnownName } from "@/lib/known-name";
import { useAccount } from "@/lib/queries";

const LINKS = [
  { href: "/#how-it-works", label: "how" },
  { href: "/#whats-inside", label: "inside" },
  { href: "/#questions", label: "questions" },
] as const;

export function SiteHeader() {
  const t = useTranslations("header");
  const common = useTranslations("common");
  const { data, error } = useAccount();
  const known = useKnownName();
  // A sleeping API takes up to a minute to answer. Never leave the buttons out while waiting.
  const signedOut = error instanceof ApiError && error.status === 401;
  const name = signedOut ? null : (data?.name ?? known);
  return (
    <header className="sticky top-0 z-30 bg-canvas">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
        <Logo />
        <nav aria-label={t("label")} className="hidden items-center gap-1 lg:flex">
          {LINKS.map((link) => (
            <Button key={link.href} asChild variant="ghost">
              <Link href={link.href}>{t(link.label)}</Link>
            </Button>
          ))}
        </nav>
        <div className="hidden items-center gap-1 lg:flex">
          <LanguageMenu crowded />
          <ThemeToggle />
          {name ? (
            <Button asChild>
              <Link href="/app" title={name} className="max-w-48">
                <span className="truncate">{name}</span>
              </Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost">
                <Link href="/sign-in">{t("signIn")}</Link>
              </Button>
              <Button asChild>
                <Link href="/sign-up">{t("createAccount")}</Link>
              </Button>
            </>
          )}
        </div>
        <div className="flex items-center lg:hidden">
          <LanguageMenu crowded />
          <ThemeToggle />
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={common("openMenu")}>
                <MenuIcon className="!size-5" />
              </Button>
            </DialogTrigger>
            <DialogContent
              title={common("menu")}
              side="right"
              className="flex w-72 flex-col gap-1 p-4"
            >
              {LINKS.map((link) => (
                <DialogClose key={link.href} asChild>
                  <Button asChild variant="ghost" size="lg" className="justify-start px-4">
                    <Link href={link.href}>{t(link.label)}</Link>
                  </Button>
                </DialogClose>
              ))}
              {name ? (
                <DialogClose asChild>
                  <Button asChild size="lg" className="mt-4">
                    <Link href="/app" title={name}>
                      <span className="truncate">{name}</span>
                    </Link>
                  </Button>
                </DialogClose>
              ) : (
                <>
                  <Button asChild variant="ghost" size="lg" className="justify-start px-4">
                    <Link href="/sign-in">{t("signIn")}</Link>
                  </Button>
                  <Button asChild size="lg" className="mt-4">
                    <Link href="/sign-up">{t("createAccount")}</Link>
                  </Button>
                </>
              )}
              <InstallButton size="lg" variant="secondary" />
            </DialogContent>
          </Dialog>
        </div>
      </div>
    </header>
  );
}
