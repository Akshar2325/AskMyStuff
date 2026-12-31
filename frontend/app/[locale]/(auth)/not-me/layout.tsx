import { Words } from "@/i18n/words";
import { hiddenPage } from "@/lib/seo";

export const generateMetadata = () => hiddenPage("notMe");

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Words of={["notMe"]}>{children}</Words>;
}
