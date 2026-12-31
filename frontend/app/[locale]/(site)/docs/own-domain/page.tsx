import { getTranslations } from "next-intl/server";
import { LegalPage } from "@/components/marketing/legal";
import { ownDomainGuide } from "@/lib/content";
import { publicPage } from "@/lib/seo";

export const generateMetadata = () =>
  publicPage("/docs/own-domain", "ownDomain", { markdown: true });

export default async function OwnDomainGuidePage() {
  return <LegalPage {...ownDomainGuide(await getTranslations())} />;
}
