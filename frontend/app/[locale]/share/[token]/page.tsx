import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { SharedConversation, SharedNotice, SharedPage } from "@/components/shared-page";
import { Button } from "@/components/ui/button";
import { WhileWaking } from "@/components/while-waking";
import { LANGUAGES } from "@/i18n/languages";
import { NAME } from "@/lib/content";
import { loadSharedChat } from "@/lib/shared-chat";

type Props = PageProps<"/[locale]/share/[token]">;

/** A preview shows the title and our picture. What the answers say is only on the page. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const chat = await loadSharedChat((await params).token);
  const t = await getTranslations();
  const noChat = t(chat === "off" ? "sharedChat.off.title" : "sharedChat.previewTitle");
  const title = typeof chat === "object" ? chat.title : noChat;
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
  const t = await getTranslations();
  const notice = (reason: typeof chat) => (
    <SharedNotice title={t(`sharedChat.${reason}.title`)} text={t(`sharedChat.${reason}.text`)}>
      <Button asChild variant="secondary" className="mt-2">
        <a href="">{t("common.tryAgain")}</a>
      </Button>
    </SharedNotice>
  );
  return (
    <SharedPage>
      {chat === "waking" ? (
        <WhileWaking gaveUp={notice("broken")}>{notice(chat)}</WhileWaking>
      ) : (
        notice(chat)
      )}
    </SharedPage>
  );
}
