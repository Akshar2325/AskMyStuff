import { Suspense } from "react";
import { LanguageMenu } from "@/components/language-switcher";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Words } from "@/i18n/words";
import { hiddenPage } from "@/lib/seo";

export const generateMetadata = () => hiddenPage("connect");

export default function ConnectLayout({ children }: { children: React.ReactNode }) {
  return (
    <Words of={["appErrors", "connect", "errors"]}>
      <div className="flex min-h-dvh flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Logo />
          <div className="flex items-center gap-1">
            <LanguageMenu />
            <ThemeToggle />
          </div>
        </div>
        <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center py-10">
          <Suspense>{children}</Suspense>
        </main>
      </div>
    </Words>
  );
}
