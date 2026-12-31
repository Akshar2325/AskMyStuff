import { Words } from "@/i18n/words";
import { hiddenPage } from "@/lib/seo";

export const generateMetadata = () => hiddenPage("onboarding");

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <Words of={["onboarding", "files", "shell", "errors", "appErrors", "saved"]}>{children}</Words>
  );
}
