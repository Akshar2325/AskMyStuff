import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReloadWhenAwake } from "@/components/reload-when-awake";
import { SharedConversation, SharedNotice, SharedPage } from "@/components/shared-page";
import { Button } from "@/components/ui/button";
import { NAME, SHARED_CHAT, TAGLINE } from "@/lib/content";
import { loadSharedChat } from "@/lib/shared-chat";

type Props = PageProps<"/share/[token]">;

/** A preview shows the title and our picture. What the answers say is only on the page. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const chat = await loadSharedChat((await params).token);
  const title = typeof chat === "object" ? chat.title : SHARED_CHAT.title;
  return {
    title,
    description: SHARED_CHAT.description,
    robots: { index: false, follow: false, noarchive: true },
    referrer: "no-referrer",
    openGraph: {
      type: "article",
      siteName: NAME,
      title,
      description: SHARED_CHAT.description,
      images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: TAGLINE }],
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
  return (
    <SharedPage>
      {!busy && <ReloadWhenAwake />}
      <SharedNotice
        title={busy ? "Too many visits at once" : "The server is waking up"}
        text={
          busy
            ? "Wait a minute, then open the chat again."
            : "It sleeps when nobody is here. The chat opens by itself in up to a minute."
        }
      >
        <Button asChild variant="secondary" className="mt-2">
          <a href="">Try again</a>
        </Button>
      </SharedNotice>
    </SharedPage>
  );
}
