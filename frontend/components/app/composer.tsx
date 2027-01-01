"use client";

import { ArrowUp, Check, ChevronDown, Paperclip, Square, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { DropdownMenu } from "radix-ui";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu";
import { Tip } from "@/components/ui/misc";
import { PICKER } from "@/lib/files";
import { useAccount, useFiles, useUpload, useUploading, useUsage } from "@/lib/queries";
import type { StoredFile } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LengthPicker } from "./length-picker";
import { ModelPicker } from "./model-picker";
import { StatusBadge } from "./uploads";
import { nearLimit } from "./usage";
import { VoiceButton } from "./voice-button";

export type ComposerProps = {
  text: string;
  onText: (text: string) => void;
  scope: string[];
  onScope: (ids: string[]) => void;
  /** Files added from this chat. They are listed above the box until the next question. */
  added: string[];
  onAdded: (ids: string[]) => void;
  onSend: (text: string) => void;
  busy: boolean;
  onStop?: () => void;
  /** Set in a project: only its files are offered, and new files go into it. */
  projectId?: string | null;
};

export function Composer(props: ComposerProps) {
  const { text, onText, scope, onScope, added, onAdded, onSend, busy, onStop, projectId } = props;
  const t = useTranslations("chat.box");
  const { data: account } = useAccount();
  const { data: usage } = useUsage();
  const { data: allFiles = [] } = useFiles();
  const files = projectId ? allFiles.filter((file) => file.project_id === projectId) : allFiles;
  const uploading = useUploading(projectId);
  const upload = useUpload(projectId);
  const picker = useRef<HTMLInputElement>(null);
  const shown = files.filter((file) => added.includes(file.id));
  const canSend = text.trim().length > 0 && !busy;
  const send = () => canSend && onSend(text.trim());

  return (
    <div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
        className="@container rounded-lg border border-border-strong bg-canvas transition-colors duration-150 focus-within:border-ink"
      >
        {(shown.length > 0 || uploading.length > 0) && (
          <ul className="flex flex-wrap gap-2 border-b border-hairline p-3">
            {uploading.map((name, index) => (
              <AddedFile key={`${name}-${index}`} name={name} status="uploading" />
            ))}
            {shown.map((file) => (
              <AddedFile
                key={file.id}
                name={file.name}
                status={file.status}
                onHide={() => onAdded(added.filter((id) => id !== file.id))}
              />
            ))}
          </ul>
        )}
        <textarea
          value={text}
          onChange={(event) => onText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              send();
            }
          }}
          rows={1}
          maxLength={4000}
          autoFocus
          aria-label={t("label")}
          placeholder={t("placeholder")}
          className="block field-sizing-content max-h-52 min-h-14 w-full resize-none bg-transparent px-4 pt-4 text-base leading-relaxed text-ink placeholder:text-quiet focus-visible:outline-none"
        />
        <div className="flex items-center gap-1 p-2">
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            accept={PICKER}
            aria-label={t("addHere")}
            onChange={async (event) => {
              const chosen = [...(event.target.files ?? [])];
              event.target.value = "";
              const done = await upload(chosen);
              onAdded(done.map((file) => file.id));
            }}
          />
          <Tip label={t("add")}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("add")}
              onClick={() => picker.current?.click()}
            >
              <Paperclip strokeWidth={1.5} />
            </Button>
          </Tip>
          <ScopePicker
            files={files}
            scope={scope}
            onScope={onScope}
            all={t(projectId ? "allInProject" : "allFiles")}
          />
          <span className="flex-1" />
          <LengthPicker />
          <ModelPicker />
          <VoiceButton text={text} onText={onText} />
          {busy && onStop ? (
            <Button size="icon" className="enter" aria-label={t("stop")} onClick={onStop}>
              <Square className="!size-3 fill-current" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon"
              aria-label={t("send")}
              disabled={!canSend}
              className={cn(
                "group transition-[background-color,scale,opacity] duration-200 ease-out",
                !canSend && "scale-90",
              )}
            >
              <ArrowUp className="transition-transform duration-200 ease-out group-hover:-translate-y-0.5" />
            </Button>
          )}
        </div>
      </form>
      <p className="mt-2 text-center text-xs text-quiet">
        {t(account?.ai_mode === "offline" ? "offline" : "check")}
        {usage && nearLimit(usage.questions) && (
          <span className="mt-1 block font-medium text-ink tabular-nums">
            {t("used", usage.questions)}
          </span>
        )}
      </p>
    </div>
  );
}

function AddedFile({
  name,
  status,
  onHide,
}: {
  name: string;
  status: StoredFile["status"] | "uploading";
  onHide?: () => void;
}) {
  const t = useTranslations("chat.box");
  return (
    <li className="enter flex max-w-full items-center gap-3 rounded-sm bg-surface-soft py-1 pr-1 pl-3 text-sm">
      <span className="truncate text-ink">{name}</span>
      <StatusBadge status={status} />
      <Button
        variant="ghost"
        size="icon"
        className="size-7"
        disabled={!onHide}
        onClick={onHide}
        aria-label={t("hide", { name })}
      >
        <X strokeWidth={1.5} />
      </Button>
    </li>
  );
}

function ScopePicker({
  files,
  scope,
  onScope,
  all,
}: {
  all: string;
  files: StoredFile[];
  scope: string[];
  onScope: (ids: string[]) => void;
}) {
  const t = useTranslations("chat.box");
  const ready = files.filter((file) => file.status === "ready");
  const chosen = ready.filter((file) => scope.includes(file.id));
  if (ready.length < 2 && !chosen.length) return null;
  const label =
    chosen.length === 0
      ? all
      : chosen.length === 1
        ? chosen[0].name
        : t("someFiles", { count: chosen.length });
  const item =
    "flex min-h-9 cursor-pointer items-center gap-2 rounded-sm py-1.5 pr-3 pl-2 text-sm text-ink outline-none data-highlighted:bg-ink/5";
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" className="h-9 min-w-0 shrink px-2.5 font-normal">
          <span className="truncate">{label}</span>
          <ChevronDown strokeWidth={1.5} />
        </Button>
      </MenuTrigger>
      <MenuContent align="start" className="max-h-80 w-72 overflow-y-auto">
        <DropdownMenu.Label className="px-2 py-1.5 text-xs text-quiet">
          {t("searchIn")}
        </DropdownMenu.Label>
        <DropdownMenu.CheckboxItem
          className={item}
          checked={!chosen.length}
          onCheckedChange={() => onScope([])}
        >
          <Tick />
          {all}
        </DropdownMenu.CheckboxItem>
        {ready.map((file) => (
          <DropdownMenu.CheckboxItem
            key={file.id}
            className={item}
            checked={scope.includes(file.id)}
            // Keep the menu open, so several files can be picked in one go.
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={(checked) =>
              onScope(checked ? [...scope, file.id] : scope.filter((id) => id !== file.id))
            }
          >
            <Tick />
            <span className="min-w-0 break-words">{file.name}</span>
          </DropdownMenu.CheckboxItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

export function Tick() {
  return (
    <span className="size-4 shrink-0">
      <DropdownMenu.ItemIndicator>
        <Check className="size-4" strokeWidth={1.5} />
      </DropdownMenu.ItemIndicator>
    </span>
  );
}
