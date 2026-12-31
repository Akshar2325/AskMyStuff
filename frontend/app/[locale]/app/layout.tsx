import type { Metadata } from "next";
import { Suspense } from "react";
import { Shell } from "@/components/app/shell";

export const metadata: Metadata = { title: "Your files", robots: { index: false } };

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense>
      <Shell>{children}</Shell>
    </Suspense>
  );
}
