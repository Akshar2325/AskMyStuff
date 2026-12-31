"use client";

import { Check, Globe } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { DropdownMenu } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu";
import { type Language, LANGUAGE_CODES, LANGUAGES, pathIn } from "@/i18n/languages";
import { usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { cn } from "@/lib/utils";

const { name: COOKIE, maxAge } = routing.localeCookie as { name: string; maxAge: number };

/**
 * A normal link to this page in another language, so it also works without JavaScript and in a new
 * tab. The whole page is loaded again: its fonts, its words and the installed app all change.
 */
function useLanguageLink() {
  const path = usePathname();
  return (language: Language) => ({
    href: pathIn(language, path),
    lang: LANGUAGES[language].tag,
    hrefLang: language,
    onClick: (event: React.MouseEvent<HTMLAnchorElement>) => {
      // Without this, the address without a language would lead back to the old one.
      document.cookie = `${COOKIE}=${language}; path=/; max-age=${maxAge}; samesite=lax`;
      event.currentTarget.href = pathIn(language, path) + location.search + location.hash;
    },
  });
}

/** For headers. Where there is little room, only the globe is shown. */
export function LanguageMenu({ crowded }: { crowded?: boolean }) {
  const t = useTranslations("language");
  const current = useLocale();
  const link = useLanguageLink();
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
              asChild
              className="flex h-9 cursor-pointer items-center justify-between gap-6 rounded-sm px-2.5 text-sm text-ink outline-none data-highlighted:bg-ink/5"
            >
              <a {...link(language)}>
                {LANGUAGES[language].name}
                <DropdownMenu.ItemIndicator>
                  <Check className="size-4" strokeWidth={1.5} aria-hidden />
                </DropdownMenu.ItemIndicator>
              </a>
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
  const link = useLanguageLink();
  return (
    <ul aria-label={t("title")} className={cn("flex flex-wrap", className)}>
      {LANGUAGE_CODES.map((language) => (
        <li key={language}>
          <a
            {...link(language)}
            aria-current={language === current ? "true" : undefined}
            className={linkClassName}
          >
            {LANGUAGES[language].name}
          </a>
        </li>
      ))}
    </ul>
  );
}
