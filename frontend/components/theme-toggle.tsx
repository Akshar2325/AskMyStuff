"use client";

import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setTheme, type ThemeChoice, useTheme, useThemeChoice } from "@/lib/theme";
import { cn } from "@/lib/utils";

export function ThemeToggle({ className }: { className?: string }) {
  const theme = useTheme();
  return (
    <Button
      variant="ghost"
      size="icon"
      className={className}
      aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
      onClick={(event) => setTheme(theme === "dark" ? "light" : "dark", event.currentTarget)}
    >
      {/* Shown by CSS, so the right icon is there before React starts. */}
      <Moon className="pop dark:hidden" strokeWidth={1.5} />
      <Sun className="pop hidden dark:block" strokeWidth={1.5} />
    </Button>
  );
}

const CHOICES: { value: ThemeChoice; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match my device" },
];

export function ThemePicker() {
  const choice = useThemeChoice();
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="sr-only">Theme</legend>
      {CHOICES.map(({ value, label }) => (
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
          {label}
        </label>
      ))}
    </fieldset>
  );
}
