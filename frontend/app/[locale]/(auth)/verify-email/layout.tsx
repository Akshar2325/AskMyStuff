import { Words } from "@/i18n/words";
import { hiddenPage } from "@/lib/seo";

export const generateMetadata = () => hiddenPage("verifyEmail");

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Words of={["verify"]}>{children}</Words>;
}
