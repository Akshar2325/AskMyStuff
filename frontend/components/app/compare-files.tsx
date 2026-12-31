"use client";

import { Columns2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import type { StoredFile } from "@/lib/types";

/** Asks for two files and a topic, and turns them into a question about just those two. */
export function CompareFiles({
  files,
  busy,
  onCompare,
}: {
  files: StoredFile[];
  busy: boolean;
  onCompare: (question: string, ids: string[]) => void;
}) {
  const t = useTranslations("chat.compare");
  const common = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState(files[0].id);
  const [second, setSecond] = useState(files[1].id);
  const name = (id: string) => files.find((file) => file.id === id)?.name ?? "";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" disabled={busy}>
          <Columns2 strokeWidth={1.5} />
          {t("title")}
        </Button>
      </DialogTrigger>
      <DialogContent title={t("title")} description={t("text")}>
        <form
          className="mt-6 grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            const topic = String(new FormData(event.currentTarget).get("topic")).trim();
            setOpen(false);
            const names = { first: name(first), second: name(second) };
            onCompare(topic ? t("questionOn", { ...names, topic }) : t("question", names), [
              first,
              second,
            ]);
          }}
        >
          <FileChoice label={t("first")} files={files} value={first} onChange={setFirst} />
          <FileChoice label={t("second")} files={files} value={second} onChange={setSecond} />
          <Field
            label={t("topic")}
            name="topic"
            placeholder={t("topicExample")}
            hint={t("topicHint")}
            maxLength={200}
          />
          {first === second && (
            <p role="alert" className="text-sm text-danger">
              {t("same")}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="secondary">{common("cancel")}</Button>
            </DialogClose>
            <Button type="submit" disabled={first === second}>
              {t("action")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FileChoice({
  label,
  files,
  value,
  onChange,
}: {
  label: string;
  files: StoredFile[];
  value: string;
  onChange: (id: string) => void;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-sm font-medium text-ink">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 w-full rounded-sm border border-hairline bg-canvas px-3 text-base text-ink hover:border-border-strong sm:text-sm"
      >
        {files.map((file) => (
          <option key={file.id} value={file.id}>
            {file.name}
          </option>
        ))}
      </select>
    </div>
  );
}
