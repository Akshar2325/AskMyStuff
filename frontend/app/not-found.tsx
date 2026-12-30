import Link from "next/link";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-7xl flex-col px-5 py-6 sm:px-8">
      <Logo />
      <div className="flex flex-1 flex-col items-start justify-center">
        <h1 className="max-w-2xl text-display-xl">I couldn’t find this page in the files</h1>
        <p className="mt-4 text-lg">The address may be mistyped, or the page was deleted.</p>
        <Button asChild size="lg" className="mt-8">
          <Link href="/">Go to the start page</Link>
        </Button>
      </div>
    </main>
  );
}
