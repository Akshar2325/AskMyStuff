"use client";

import { ImageUp, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Mark } from "@/components/logo";
import { ShownName } from "@/components/shown-name";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Spinner } from "@/components/ui/misc";
import { ApiError } from "@/lib/api";
import { useErrorText } from "@/lib/api-text";
import { NAME } from "@/lib/content";
import { useLookPicture, useSaveLook } from "@/lib/queries";
import { ACCENTS, type LookPicture, type ShareLook } from "@/lib/types";
import { cn } from "@/lib/utils";

const PICTURES = ["image/png", "image/jpeg", "image/webp"];
/** The same as in app/domains/pictures.py, which checks again. */
const MAX_MB = 2;
const PEN = {
  yellow: "bg-(--pen-yellow)",
  mint: "bg-(--pen-mint)",
  peach: "bg-(--pen-peach)",
  blue: "bg-(--pen-blue)",
};

/** How shared chats look on the own domain, with a preview that follows while someone types. */
export function DomainLook({ look, domain }: { look: ShareLook; domain: string }) {
  const t = useTranslations("ownDomain.look");
  const save = useSaveLook(t("saved"));
  const [name, setName] = useState(look.name ?? "");
  const [accent, setAccent] = useState(look.accent);
  const changed = name.trim() !== (look.name ?? "") || accent !== look.accent;
  return (
    <div className="mt-10">
      <h3 className="font-medium text-ink">{t("title")}</h3>
      <p className="mt-1 text-sm leading-relaxed">{t("text")}</p>
      <form
        className="mt-5 grid gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate({ name: name.trim() || null, accent });
        }}
      >
        <Field
          label={t("name")}
          name="shown-name"
          value={name}
          maxLength={60}
          placeholder={domain}
          autoComplete="organization"
          onChange={(event) => setName(event.target.value)}
        />
        <fieldset>
          <legend className="text-sm font-medium text-ink">{t("pen")}</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {ACCENTS.map((value) => (
              <label
                key={value}
                className={cn(
                  "flex h-10 cursor-pointer items-center gap-2 rounded-[8px] border border-hairline px-3 text-sm font-medium text-ink transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus",
                  accent === value ? "border-ink bg-ink/5" : "hover:border-border-strong",
                )}
              >
                <input
                  type="radio"
                  name="accent"
                  className="sr-only"
                  checked={accent === value}
                  onChange={() => setAccent(value)}
                />
                <span className={cn("size-4 rounded-xs", PEN[value])} aria-hidden />
                {t(`pens.${value}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <Button
          type="submit"
          variant="secondary"
          className="justify-self-start"
          disabled={!changed || save.isPending}
        >
          {t("save")}
        </Button>
      </form>
      <div className="mt-6 grid gap-5">
        <Picture kind="logo" address={look.logo} />
        <Picture kind="preview" address={look.preview} />
      </div>
      <Preview look={{ ...look, name: name.trim() || null, accent }} domain={domain} />
    </div>
  );
}

function Picture({ kind, address }: { kind: LookPicture; address: string | null }) {
  const t = useTranslations("ownDomain.look");
  const errorText = useErrorText();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const change = useLookPicture(kind);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="min-w-0 flex-1 basis-56">
        <p id={id} className="text-sm font-medium text-ink">
          {t(`${kind}.title`)}
        </p>
        <p className="mt-0.5 text-sm text-quiet">{t(`${kind}.text`)}</p>
      </div>
      <input
        ref={input}
        type="file"
        accept={PICTURES.join()}
        className="hidden"
        aria-labelledby={id}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = ""; // or the same file could not be chosen again
          if (!file) return;
          if (file.size > MAX_MB * 1024 * 1024) {
            const problem = new ApiError(0, "picture_too_large", undefined, { limit: MAX_MB });
            toast.error(errorText(problem));
          } else change.mutate(file);
        }}
      />
      <div className="flex gap-1">
        <Button
          variant="secondary"
          aria-describedby={id}
          disabled={change.isPending}
          onClick={() => input.current!.click()}
        >
          {change.isPending ? <Spinner /> : <ImageUp strokeWidth={1.5} />}
          {t(address ? "replace" : "choose")}
        </Button>
        {address && (
          <Button
            variant="ghost"
            size="icon"
            className="size-10"
            aria-label={t(`${kind}.remove`)}
            disabled={change.isPending}
            onClick={() => change.mutate(null)}
          >
            <Trash2 strokeWidth={1.5} />
          </Button>
        )}
      </div>
    </div>
  );
}

/** The top and the end of a shared chat, and what a messenger makes of its link. */
function Preview({ look, domain }: { look: ShareLook; domain: string }) {
  const t = useTranslations("ownDomain.look.example");
  return (
    <figure className="mt-8">
      <figcaption className="text-sm font-medium text-ink">{t("title")}</figcaption>
      <div className="mt-3 grid items-start gap-4 sm:grid-cols-[3fr_2fr]">
        <div
          data-testid="look-page"
          className="rounded-md border border-hairline bg-canvas px-4 text-sm"
          style={{ "--color-yellow": `var(--pen-${look.accent})` } as React.CSSProperties}
        >
          <div className="flex h-14 items-center">
            <ShownName look={look} domain={domain} />
          </div>
          <p className="mt-2 text-title-sm text-ink">{t("chat")}</p>
          <p className="mt-2 leading-relaxed">{t("answer")}</p>
          <p className="mt-3 font-file text-base leading-relaxed text-ink">
            <mark className="highlight">{t("quote")}</mark>
          </p>
          <p
            className="mt-5 flex items-center gap-1.5 border-t border-hairline py-3 text-xs text-quiet"
            style={{ "--color-yellow": "var(--pen-yellow)" } as React.CSSProperties}
          >
            <Mark className="h-4 w-3.5 text-ink" />
            {NAME}
          </p>
        </div>
        <div className="overflow-hidden rounded-md border border-hairline bg-canvas">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={look.preview ?? "/opengraph-image.png"}
            alt=""
            className="aspect-[1200/630] w-full bg-surface-strong object-cover"
          />
          <div className="p-3">
            <p className="truncate text-xs text-quiet">{domain}</p>
            <p className="mt-0.5 truncate text-sm font-medium text-ink">{t("chat")}</p>
          </div>
        </div>
      </div>
    </figure>
  );
}
