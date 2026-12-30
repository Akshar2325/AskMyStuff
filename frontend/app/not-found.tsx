import type { Metadata } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found" };

// In a file of its own, so that other pages do not load the game.
const PageRun = dynamic(() =>
  import("@/components/not-found/page-run").then((module) => module.PageRun),
);

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-7xl flex-col px-5 sm:px-8">
      <header className="flex h-16 items-center justify-between">
        <Logo />
        <ThemeToggle />
      </header>
      <main className="flex flex-1 flex-col justify-center gap-10 py-10">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <h1 className="text-hero text-ink">Page 404 ran away</h1>
          <div className="flex max-w-sm flex-col items-start gap-5">
            <p className="text-lg">
              Nothing lives at this address. It may be mistyped, or the page was deleted.
            </p>
            <Button asChild size="lg" variant="secondary">
              <Link href="/">Go to the start page</Link>
            </Button>
          </div>
        </div>
        <PageRun />
      </main>
    </div>
  );
}
