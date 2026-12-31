"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { NAME } from "@/lib/content";
import { useNameShare } from "@/lib/queries";
import type { Share } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Which of the two addresses of a shared chat to copy. Both go on working. */
export function ShareAddress({
  host,
  own,
  onChange,
}: {
  host: string;
  own: boolean;
  onChange: (own: boolean) => void;
}) {
  const t = useTranslations("ownDomain.share");
  return (
    <fieldset className="flex gap-1 rounded-[8px] bg-ink/5 p-1">
      <legend className="sr-only">{t("address")}</legend>
      {[true, false].map((value) => (
        <label
          key={String(value)}
          className={cn(
            "flex h-8 min-w-0 flex-1 cursor-pointer items-center justify-center rounded-sm px-3 text-sm font-medium transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-focus",
            own === value ? "bg-canvas text-ink shadow-sm" : "text-body hover:text-ink",
          )}
        >
          <input
            type="radio"
            name="address"
            className="sr-only"
            checked={own === value}
            onChange={() => onChange(value)}
          />
          <span className="truncate">{value ? host : NAME}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** The last part of the address, in words people can say. */
export function ShortName({ threadId, own }: { threadId: string; own: NonNullable<Share["own"]> }) {
  const t = useTranslations("ownDomain.share");
  const save = useNameShare(threadId, t("saved"));
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(String(new FormData(event.currentTarget).get("name")));
      }}
    >
      <label htmlFor="short-name" className="font-medium text-ink">
        {t("short")}
      </label>
      <div className="mt-2 flex gap-2">
        <div className="flex h-11 min-w-0 flex-1 items-center rounded-sm border border-hairline hover:border-border-strong has-focus-visible:border-focus">
          <span className="max-w-[55%] shrink-0 truncate pl-4 text-quiet" aria-hidden>
            {own.host}/
          </span>
          <Input
            id="short-name"
            name="name"
            defaultValue={own.name ?? ""}
            maxLength={40}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-describedby="short-name-hint"
            className="h-full min-w-0 flex-1 border-0 pl-0.5 hover:border-0 focus-visible:outline-0"
          />
        </div>
        <Button type="submit" variant="secondary" className="h-11" disabled={save.isPending}>
          {t("save")}
        </Button>
      </div>
      <p id="short-name-hint" className="mt-2 text-quiet">
        {t("hint")}
      </p>
    </form>
  );
}
