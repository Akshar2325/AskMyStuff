"use client";

import { Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { setTheme, type ThemeChoice, useTheme, useThemeChoice } from "@/lib/theme";
import { cn } from "@/lib/utils";

export function ThemeToggle({ className }: { className?: string }) {
  const theme = useTheme();
  const t = useTranslations("theme");
  return (
    <Button
      variant="ghost"
      size="icon"
      className={className}
      aria-label={t(theme === "dark" ? "useLight" : "useDark")}
      onClick={(event) => setTheme(theme === "dark" ? "light" : "dark", event.currentTarget)}
    >
      {/* Shown by CSS, so the right icon is there before React starts. */}
      <Moon className="pop dark:hidden" strokeWidth={1.5} />
      <Sun className="pop hidden dark:block" strokeWidth={1.5} />
    </Button>
  );
}

const CHOICES: ThemeChoice[] = ["light", "dark", "system"];

export function ThemePicker() {
  const choice = useThemeChoice();
  const t = useTranslations("theme");
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="sr-only">{t("title")}</legend>
      {CHOICES.map((value) => (
        <label
          key={value}
          className={cn(
            "flex h-10 cursor-pointer items-center rounded-[8px] border border-hairline px-4 text-sm font-medium text-ink transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus",
            choice === value ? "border-ink bg-ink/5" : "hover:border-border-strong",
          )}
        >
          <input
            type="radio"
            name="theme"
            className="sr-only"
            checked={choice === value}
            onChange={(event) => setTheme(value, event.currentTarget.parentElement!)}
          />
          {t(value)}
        </label>
      ))}
    </fieldset>
  );
}
