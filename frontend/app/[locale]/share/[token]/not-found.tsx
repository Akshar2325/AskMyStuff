import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { SharedNotice, SharedPage } from "@/components/shared-page";
import { Button } from "@/components/ui/button";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("sharedChat.off"))("title") };
}

/** The same page for a link that was turned off, one that was mistyped and one that never was. */
export default function LinkIsOff() {
  const t = useTranslations("sharedChat.off");
  return (
    <SharedPage>
      <SharedNotice title={t("title")} text={t("text")}>
        <Button asChild variant="secondary" className="mt-2">
          {/* Not <Link>. See components/shared-page.tsx. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/">{t("action")}</a>
        </Button>
      </SharedNotice>
    </SharedPage>
  );
}
