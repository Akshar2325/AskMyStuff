import type { Metadata, Viewport } from "next";
import { getTranslations } from "next-intl/server";
import dynamic from "next/dynamic";
import { Document } from "@/app/document";
import { LanguageMenu } from "@/components/language-switcher";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { Words } from "@/i18n/words";
import { NAME } from "@/lib/content";
import { siteMetadata, siteViewport } from "@/lib/seo";

export const viewport: Viewport = siteViewport;
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return { ...(await siteMetadata()), title: `${t("notFound")} | ${NAME}` };
}

// In a file of its own, so that other pages do not load the game.
const PageRun = dynamic(() =>
  import("@/components/not-found/page-run").then((module) => module.PageRun),
);

/** Any address without a page. It has no layout around it, and proxy.ts says which language it is. */
export default async function NotFound() {
  const t = await getTranslations("notFound");
  return (
    <Document>
      <div className="mx-auto flex min-h-dvh max-w-7xl flex-col px-5 sm:px-8">
        <header className="flex h-16 items-center justify-between">
          <Logo />
          <div className="flex items-center gap-1">
            <LanguageMenu />
            <ThemeToggle />
          </div>
        </header>
        <main className="flex flex-1 flex-col justify-center gap-10 py-10">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <h1 className="text-hero text-ink">{t("title")}</h1>
            <div className="flex max-w-sm flex-col items-start gap-5">
              <p className="text-lg">{t("text")}</p>
              <Button asChild size="lg" variant="secondary">
                <Link href="/">{t("home")}</Link>
              </Button>
            </div>
          </div>
          <Words of={["notFound"]}>
            <PageRun />
          </Words>
        </main>
      </div>
    </Document>
  );
}
