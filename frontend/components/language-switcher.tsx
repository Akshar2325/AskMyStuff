"use client";

import { Check, Globe } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { DropdownMenu } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu";
import { type Language, LANGUAGE_CODES, LANGUAGES } from "@/i18n/languages";
import { LANGUAGE_COOKIE } from "@/i18n/routing";
import { cn } from "@/lib/utils";

/** Loads the page again at the same address, because its fonts and words and the installed app all
 *  change with the language. */
function choose(language: Language) {
  const { name, maxAge } = LANGUAGE_COOKIE;
  document.cookie = `${name}=${language}; path=/; max-age=${maxAge}; samesite=lax`;
  location.reload();
}

/** For headers. Where there is little room, only the globe is shown. */
export function LanguageMenu({ crowded }: { crowded?: boolean }) {
  const t = useTranslations("language");
  const current = useLocale();
  return (
    // Not modal: the page behind stays usable, like with a normal list of links.
    <Menu modal={false}>
      <MenuTrigger asChild>
        <Button variant="ghost" className="h-9 px-2.5 font-normal">
          <Globe strokeWidth={1.5} />
          <span className="sr-only">{t("change")}</span>
          <span className={cn(crowded && "hidden xl:inline")}>{LANGUAGES[current].name}</span>
        </Button>
      </MenuTrigger>
      <MenuContent
        align="end"
        className="max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto"
      >
        <DropdownMenu.RadioGroup value={current}>
          {LANGUAGE_CODES.map((language) => (
            <DropdownMenu.RadioItem
              key={language}
              value={language}
              lang={LANGUAGES[language].tag}
              onSelect={() => choose(language)}
              className="flex h-9 cursor-pointer items-center justify-between gap-6 rounded-sm px-2.5 text-sm text-ink outline-none data-highlighted:bg-ink/5"
            >
              {LANGUAGES[language].name}
              <DropdownMenu.ItemIndicator>
                <Check className="size-4" strokeWidth={1.5} aria-hidden />
              </DropdownMenu.ItemIndicator>
            </DropdownMenu.RadioItem>
          ))}
        </DropdownMenu.RadioGroup>
      </MenuContent>
    </Menu>
  );
}

/** Every language at once, for the footer and the settings. */
export function LanguageList({
  className,
  linkClassName,
}: {
  className?: string;
  linkClassName: string;
}) {
  const t = useTranslations("language");
  const current = useLocale();
  return (
    <ul aria-label={t("title")} className={cn("flex flex-wrap", className)}>
      {LANGUAGE_CODES.map((language) => (
        <li key={language}>
          <button
            type="button"
            lang={LANGUAGES[language].tag}
            aria-current={language === current ? "true" : undefined}
            onClick={() => choose(language)}
            className={linkClassName}
          >
            {LANGUAGES[language].name}
          </button>
        </li>
      ))}
    </ul>
  );
}
