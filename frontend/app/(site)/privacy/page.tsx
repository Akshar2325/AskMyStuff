import { LegalPage } from "@/components/marketing/legal";
import { PRIVACY } from "@/lib/content";
import { publicPage } from "@/lib/seo";

export const metadata = publicPage("/privacy", "Privacy", PRIVACY.description);

export default function PrivacyPage() {
  return <LegalPage {...PRIVACY} />;
}
