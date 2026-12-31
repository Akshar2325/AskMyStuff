"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Chat } from "@/components/app/chat";
import { Page } from "@/components/app/shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { useThread } from "@/lib/queries";

export default function ChatPage() {
  const { id } = useParams<{ id: string }>();
  const { data: thread, error } = useThread(id);

  if (error) {
    return (
      <Page title="This chat isn’t here" intro="It may have been deleted.">
        <Button asChild>
          <Link href="/app">Start a new chat</Link>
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
