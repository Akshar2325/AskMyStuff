import { getTranslations } from "next-intl/server";
import { LegalPage } from "@/components/marketing/legal";
import { terms } from "@/lib/content";
import { publicPage } from "@/lib/seo";

export const generateMetadata = () => publicPage("/terms", "terms", { markdown: true });

export default async function TermsPage() {
  return <LegalPage {...terms(await getTranslations())} />;
}
