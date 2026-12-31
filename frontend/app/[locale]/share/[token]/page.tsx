import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { SharedConversation, SharedNotice, SharedPage } from "@/components/shared-page";
import { Button } from "@/components/ui/button";
import { WhileWaking } from "@/components/while-waking";
import { LANGUAGES } from "@/i18n/languages";
import { Words } from "@/i18n/words";
import { NAME, SITE_URL } from "@/lib/content";
import { loadSharedChat, sharedOn } from "@/lib/shared-chat";

type Props = PageProps<"/[locale]/share/[token]">;

/** A preview shows the title and our picture, or the one of its owner on their domain. What the
 *  answers say is only on the page. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const chat = await loadSharedChat((await params).token);
  const t = await getTranslations();
  const noChat = t(chat === "off" ? "sharedChat.off.title" : "sharedChat.previewTitle");
  const title = typeof chat === "object" ? chat.title : noChat;
  const description = t("sharedChat.previewText");
  const domain = await sharedOn();
  const look = typeof chat === "object" ? chat.look : undefined;
  return {
    title: domain ? { absolute: `${title} | ${look?.name ?? domain}` } : title,
    ...(domain && {
      metadataBase: new URL(`https://${domain}`),
      // The page is theirs, and the app that these would install is not there.
      applicationName: null,
      authors: null,
      creator: null,
      manifest: null,
      appleWebApp: null,
    }),
    description,
    robots: { index: false, follow: false, noarchive: true },
    referrer: "no-referrer",
    openGraph: {
      type: "article",
      siteName: domain ? (look?.name ?? domain) : NAME,
      locale: LANGUAGES[await getLocale()].region,
      title,
      description,
      images: [
        look?.preview
          ? { url: look.preview, width: 1200, height: 630, alt: look.name ?? title }
          : {
              url: domain ? `${SITE_URL}/opengraph-image.png` : "/opengraph-image.png",
              width: 1200,
              height: 630,
              alt: t("landing.title"),
            },
      ],
    },
    twitter: { card: "summary_large_image" },
  };
}

export default async function SharedChatPage({ params }: Props) {
  const chat = await loadSharedChat((await params).token);
  if (chat === "off") notFound();
  const domain = await sharedOn();
  if (typeof chat === "object") {
    return (
      <SharedPage domain={domain} look={chat.look}>
        <Words of={["diagram"]}>
          <SharedConversation chat={chat} home={domain ? `${SITE_URL}/` : "/"} />
        </Words>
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
    <SharedPage domain={domain}>
      {chat === "waking" ? (
        <WhileWaking gaveUp={notice("broken")}>{notice(chat)}</WhileWaking>
      ) : (
        notice(chat)
      )}
    </SharedPage>
  );
}
