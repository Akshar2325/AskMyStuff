import { Suspense } from "react";
import { Logo } from "@/components/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="flex flex-col px-5 py-6 sm:px-10">
        <Logo />
        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <Suspense>{children}</Suspense>
        </main>
      </div>
      <aside className="hidden p-4 lg:block" aria-hidden>
        <div className="flex h-full flex-col justify-center rounded-lg bg-mint p-12 xl:p-20">
          <div className="max-w-lg -rotate-2 rounded-xs bg-canvas p-10 font-file text-lg leading-relaxed text-ink shadow-xl">
            <p className="text-2xl font-medium">4. Deposit</p>
            <p className="mt-4 text-quiet">The deposit is held in a separate protected account.</p>
            <p className="mt-4">
              <span className="highlight highlight-draw [--draw-delay:500ms]">
                The landlord must return the deposit within 21 days of the end of the tenancy,
              </span>{" "}
              with a written list of any deductions.
            </p>
            <p className="mt-4 text-quiet">Faded paint and worn carpet count as normal wear.</p>
          </div>
        </div>
      </aside>
    </div>
  );
}
