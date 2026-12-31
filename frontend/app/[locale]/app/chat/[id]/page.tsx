"use client";

import { useTranslations } from "next-intl";
import { useParams } from "next/navigation";
import { Chat } from "@/components/app/chat";
import { Page } from "@/components/app/shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { Link } from "@/i18n/navigation";
import { useThread } from "@/lib/queries";

export default function ChatPage() {
  const t = useTranslations("chat");
  const { id } = useParams<{ id: string }>();
  const { data: thread, error } = useThread(id);

  if (error) {
    return (
      <Page title={t("goneTitle")} intro={t("goneText")}>
        <Button asChild>
          <Link href="/app">{t("startNew")}</Link>
        </Button>
      </Page>
    );
  }
  if (!thread) {
    return (
      <div className="mx-auto grid max-w-3xl gap-10 px-8 py-10">
        <Skeleton className="ml-auto h-12 w-2/5" />
        <Skeleton className="h-28 w-4/5" />
      </div>
    );
  }
  return <Chat key={thread.id} thread={thread} />;
}
