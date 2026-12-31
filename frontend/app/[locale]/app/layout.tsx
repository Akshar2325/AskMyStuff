import { Suspense } from "react";
import { Shell } from "@/components/app/shell";
import { Words } from "@/i18n/words";
import { hiddenPage } from "@/lib/seo";

export const generateMetadata = () => hiddenPage("app");

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Words
      of={[
        "appErrors",
        "chat",
        "connections",
        "diagram",
        "errors",
        "export",
        "feedback",
        "files",
        "inside",
        "install",
        "memory",
        "ownDomain",
        "pdf",
        "projects",
        "saved",
        "security",
        "settings",
        "share",
        "shell",
        "steps",
        "verify",
      ]}
    >
      <Suspense>
        <Shell>{children}</Shell>
      </Suspense>
    </Words>
  );
}
