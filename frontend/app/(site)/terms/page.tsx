import { LegalPage } from "@/components/marketing/legal";
import { TERMS } from "@/lib/content";
import { publicPage } from "@/lib/seo";

export const metadata = publicPage("/terms", "Terms", TERMS.description);

export default function TermsPage() {
  return <LegalPage {...TERMS} />;
}
