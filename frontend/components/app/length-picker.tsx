"use client";

import { useTranslations } from "next-intl";
import { DropdownMenu } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu";
import { Tip } from "@/components/ui/misc";
import { LENGTHS, useAnswerLength, type AnswerLength } from "@/lib/answer-length";
import { Tick } from "./composer";

/** How much the next answer should say. */
export function LengthPicker() {
  const t = useTranslations("chat.length");
  const { length, choose } = useAnswerLength();
  const label = `${t("label")}: ${t(`${length}.name`)}`;
  return (
    <Menu>
      <Tip label={label}>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon" className="shrink-0" aria-label={label}>
            <Lines length={length} />
          </Button>
        </MenuTrigger>
      </Tip>
      <MenuContent align="end" className="w-64">
        <DropdownMenu.Label className="px-2 py-1.5 text-xs text-quiet">
          {t("label")}
        </DropdownMenu.Label>
        <DropdownMenu.RadioGroup value={length} onValueChange={choose}>
          {LENGTHS.map((each) => (
            <DropdownMenu.RadioItem
              key={each}
              value={each}
              className="flex cursor-pointer items-center gap-2 rounded-sm py-2 pr-3 pl-2 text-sm text-ink outline-none data-highlighted:bg-ink/5"
            >
              <Tick />
              <span>
                {t(`${each}.name`)}
                <span className="block text-xs text-quiet">{t(`${each}.text`)}</span>
              </span>
            </DropdownMenu.RadioItem>
          ))}
        </DropdownMenu.RadioGroup>
      </MenuContent>
    </Menu>
  );
}

/** Four lines of text. As many as the answer gets are dark. */
function Lines({ length }: { length: AnswerLength }) {
  const dark = { short: 1, normal: 2, detailed: 4 }[length];
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      {["M4 5h16", "M4 9.7h16", "M4 14.4h16", "M4 19h9"].map((line, index) => (
        <path key={line} d={line} strokeLinecap="round" opacity={index < dark ? 1 : 0.3} />
      ))}
    </svg>
  );
}
