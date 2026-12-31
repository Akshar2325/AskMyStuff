import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ReloadWhenAwake } from "@/components/reload-when-awake";
import { SharedConversation, SharedNotice, SharedPage } from "@/components/shared-page";
import { Button } from "@/components/ui/button";
import { LANGUAGES } from "@/i18n/languages";
import { NAME } from "@/lib/content";
import { loadSharedChat } from "@/lib/shared-chat";

type Props = PageProps<"/[locale]/share/[token]">;

/** A preview shows the title and our picture. What the answers say is only on the page. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const chat = await loadSharedChat((await params).token);
  const t = await getTranslations();
  const title = typeof chat === "object" ? chat.title : t("sharedChat.previewTitle");
  const description = t("sharedChat.previewText");
  return {
    title,
    description,
    robots: { index: false, follow: false, noarchive: true },
    referrer: "no-referrer",
    openGraph: {
      type: "article",
      siteName: NAME,
      locale: LANGUAGES[await getLocale()].region,
      title,
      description,
      images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: t("landing.title") }],
    },
    twitter: { card: "summary_large_image" },
  };
}

export default async function SharedChatPage({ params }: Props) {
  const chat = await loadSharedChat((await params).token);
  if (chat === "off") notFound();
  if (typeof chat === "object") {
    return (
      <SharedPage>
        <SharedConversation chat={chat} />
      </SharedPage>
    );
  }
  const busy = chat === "busy";
  const t = await getTranslations();
  return (
    <SharedPage>
      {!busy && <ReloadWhenAwake />}
      <SharedNotice
        title={t(busy ? "sharedChat.busy.title" : "sharedChat.waking.title")}
        text={t(busy ? "sharedChat.busy.text" : "sharedChat.waking.text")}
      >
        <Button asChild variant="secondary" className="mt-2">
          <a href="">{t("common.tryAgain")}</a>
        </Button>
      </SharedNotice>
    </SharedPage>
  );
}
