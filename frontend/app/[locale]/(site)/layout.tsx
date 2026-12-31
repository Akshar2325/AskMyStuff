import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { Words } from "@/i18n/words";

/** Without this, /anything.txt would be taken for a language. */
export const dynamicParams = false;

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <Words of={["header", "install"]}>
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
    </Words>
  );
}
