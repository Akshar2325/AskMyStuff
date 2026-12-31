import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SharedNotice, SharedPage } from "@/components/shared-page";
import { Button } from "@/components/ui/button";
import { SITE_URL } from "@/lib/content";
import { sharedOn } from "@/lib/shared-chat";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("sharedChat.off"))("title") };
}

/** The same page for a link that was turned off, one that was mistyped and one that never was. */
export default async function LinkIsOff() {
  const t = await getTranslations("sharedChat.off");
  const domain = await sharedOn();
  return (
    <SharedPage domain={domain}>
      <SharedNotice title={t("title")} text={t("text")}>
        <Button asChild variant="secondary" className="mt-2">
          {/* Not <Link>. See components/shared-page.tsx. */}
          <a href={domain ? `${SITE_URL}/` : "/"}>{t("action")}</a>
        </Button>
      </SharedNotice>
    </SharedPage>
  );
}
