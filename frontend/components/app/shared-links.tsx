"use client";

import { ExternalLink, Link2Off } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Skeleton, Tip } from "@/components/ui/misc";
import { useErrorText } from "@/lib/api-text";
import { useShares, useTurnOffAllShares, useTurnOffShare } from "@/lib/queries";
import type { Share } from "@/lib/types";
import { CopyLink } from "./share-chat";

/** Every link that is on, so that none is forgotten. */
export function SharedLinks() {
  const t = useTranslations("share.list");
  const errorText = useErrorText();
  const { data: shares, error } = useShares();
  const turnOffAll = useTurnOffAllShares();
  if (error) return <p>{errorText(error)}</p>;
  if (!shares) return <Skeleton className="h-16" />;
  if (!shares.length) return <p className="leading-relaxed">{t("empty")}</p>;
  return (
    <>
      <ul className="-mt-3">
        {shares.map((share) => (
          <Row key={share.thread_id} share={share} />
        ))}
      </ul>
      {shares.length > 1 && (
        <Confirm
          title={t("allTitle")}
          description={t("allText")}
          action={t("turnOffAll")}
          onConfirm={() => turnOffAll.mutate()}
        >
          <Button variant="secondary" className="mt-5 text-danger">
            {t("turnOffAll")}
          </Button>
        </Confirm>
      )}
    </>
  );
}

function Row({ share }: { share: Share }) {
  const t = useTranslations("share");
  const format = useFormatter();
  const turnOff = useTurnOffShare(share.thread_id);
  const url = share.own?.url ?? share.url;
  const date = format.dateTime(new Date(share.updated_at), { dateStyle: "long" });
  return (
    <li className="flex items-center gap-1 border-b border-hairline py-3 last:border-b-0 last:pb-0">
      <div className="min-w-0 flex-1 pr-2">
        <p className="truncate font-medium text-ink" title={share.title}>
          {share.title}
        </p>
        <p className="text-sm text-quiet">{t("list.copyOf", { date })}</p>
      </div>
      <Tip label={t("open")}>
        <Button asChild variant="ghost" size="icon">
          <a href={url} target="_blank" aria-label={t("list.open", { title: share.title })}>
            <ExternalLink strokeWidth={1.5} />
          </a>
        </Button>
      </Tip>
      <CopyLink url={url} small />
      <Tip label={t("list.turnOff")}>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("list.turnOffThis", { title: share.title })}
          onClick={() => turnOff.mutate()}
          disabled={turnOff.isPending}
        >
          <Link2Off strokeWidth={1.5} />
        </Button>
      </Tip>
    </li>
  );
}
