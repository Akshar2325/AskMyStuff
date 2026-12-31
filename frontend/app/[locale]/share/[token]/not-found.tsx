import { useLocale, useTranslations } from "next-intl";
import { SharedNotice, SharedPage } from "@/components/shared-page";
import { Button } from "@/components/ui/button";
import { pathIn } from "@/i18n/languages";

/** The same page for a link that was turned off, one that was mistyped and one that never was. */
export default function LinkIsOff() {
  const t = useTranslations("sharedChat.off");
  return (
    <SharedPage>
      <SharedNotice title={t("title")} text={t("text")}>
        <Button asChild variant="secondary" className="mt-2">
          {/* Not <Link>. See components/shared-page.tsx. */}
          <a href={pathIn(useLocale(), "/")}>{t("action")}</a>
        </Button>
      </SharedNotice>
    </SharedPage>
  );
}
