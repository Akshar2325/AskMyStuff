import { getTranslations } from "next-intl/server";
import { LegalPage } from "@/components/marketing/legal";
import { privacy } from "@/lib/content";
import { publicPage } from "@/lib/seo";

export const generateMetadata = () => publicPage("/privacy", "privacy", { markdown: true });

export default async function PrivacyPage() {
  return <LegalPage {...privacy(await getTranslations())} />;
}
