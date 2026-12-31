import { Words } from "@/i18n/words";
import { hiddenPage } from "@/lib/seo";

export const generateMetadata = async () => ({ ...(await hiddenPage("twoStep")), alternates: {} });

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Words of={["twoStep"]}>{children}</Words>;
}
