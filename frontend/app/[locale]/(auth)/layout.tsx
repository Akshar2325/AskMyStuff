import { Suspense } from "react";
import { AuthPaper } from "@/components/auth-paper";
import { LanguageMenu } from "@/components/language-switcher";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Words } from "@/i18n/words";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <Words of={["auth", "paper", "errors"]}>
      <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="flex flex-col px-5 py-6 sm:px-10">
          <div className="flex items-center justify-between">
            <Logo />
            <div className="flex items-center gap-1">
              <LanguageMenu />
              <ThemeToggle />
            </div>
          </div>
          <main className="enter mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
            <Suspense>{children}</Suspense>
          </main>
        </div>
        <aside className="hidden p-4 lg:block" aria-hidden>
          <div className="sticky top-4 flex h-[calc(100dvh-32px)] flex-col justify-center overflow-hidden rounded-lg bg-mint p-10 xl:p-16">
            <AuthPaper />
          </div>
        </aside>
      </div>
    </Words>
  );
}
