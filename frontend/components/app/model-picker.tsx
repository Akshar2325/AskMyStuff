"use client";

import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { DropdownMenu } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu";
import { describeModel, useChatModel } from "@/lib/chat-model";
import { Tick } from "./composer";

/** Which AI writes the next answer. Only there if the server has more than one. */
export function ModelPicker() {
  const t = useTranslations("chat.box");
  const { models, model, choose } = useChatModel();
  if (models.length < 2) return null;
  const { name, short } = describeModel(model);
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-9 shrink-0 px-2.5 font-normal"
          aria-label={`${t("model")}: ${name}`}
        >
          <span className="@lg:hidden">{short}</span>
          <span className="hidden @lg:inline">{name}</span>
          <ChevronDown strokeWidth={1.5} />
        </Button>
      </MenuTrigger>
      <MenuContent align="end" className="w-64">
        <DropdownMenu.Label className="px-2 py-1.5 text-xs text-quiet">
          {t("model")}
        </DropdownMenu.Label>
        <DropdownMenu.RadioGroup value={model} onValueChange={choose}>
          {models.map((id) => {
            const { name, provider } = describeModel(id);
            return (
              <DropdownMenu.RadioItem
                key={id}
                value={id}
                className="flex cursor-pointer items-center gap-2 rounded-sm py-2 pr-3 pl-2 text-sm text-ink outline-none data-highlighted:bg-ink/5"
              >
                <Tick />
                <span>
                  {name}
                  <span className="block text-xs text-quiet">{provider}</span>
                </span>
              </DropdownMenu.RadioItem>
            );
          })}
        </DropdownMenu.RadioGroup>
      </MenuContent>
    </Menu>
  );
}
