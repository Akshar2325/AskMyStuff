"use client";

import { Check, Copy, Download, Printer } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { backupCodesFile, backupCodesText } from "@/lib/backup-codes";

/** Shows new backup codes, the only time they can be seen. It closes once they are saved. */
export function BackupCodes({
  codes,
  first,
  email,
  onDone,
}: {
  codes: string[];
  /** True when two-step login was turned on just now. */
  first: boolean;
  email: string;
  onDone: () => void;
}) {
  const t = useTranslations("security.save");
  const format = useFormatter();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [made] = useState(() => new Date());

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error(t("copyFailed"));
    }
  };
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([backupCodesFile(t, format, { email, codes, made })], { type: "text/plain" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "askmystuff-backup-codes.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Dialog open>
      <DialogContent
        locked
        className="top-[max(16px,8vh)] max-h-[88vh]"
        title={t(first ? "titleOn" : "titleNew")}
        description={t("text")}
      >
        <ul
          aria-label={t("list")}
          className="mt-5 grid grid-cols-2 gap-x-3 gap-y-2 rounded-md border border-hairline bg-surface-soft px-3 py-4 text-center text-sm whitespace-nowrap text-ink tabular-nums sm:text-base sm:tracking-wide"
        >
          {codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={copy}>
            {copied ? (
              <Check className="pop text-success" strokeWidth={2} />
            ) : (
              <Copy strokeWidth={1.5} />
            )}
            {t(copied ? "copied" : "copy")}
          </Button>
          <Button variant="secondary" size="sm" onClick={download}>
            <Download strokeWidth={1.5} />
            {t("download")}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer strokeWidth={1.5} />
            {t("print")}
          </Button>
        </div>
        <label className="mt-6 flex cursor-pointer items-center gap-3 text-sm text-ink">
          <input
            type="checkbox"
            checked={saved}
            onChange={(event) => setSaved(event.target.checked)}
            className="size-5 shrink-0 accent-success"
          />
          {t("confirm")}
        </label>
        <Button className="mt-5 h-11 w-full" disabled={!saved} onClick={onDone}>
          {t("done")}
        </Button>
      </DialogContent>
      {createPortal(<Sheet codes={codes} email={email} made={made} />, document.body)}
    </Dialog>
  );
}

/** What goes on paper. globals.css hides everything else while this is on the page. */
function Sheet({ codes, email, made }: { codes: string[]; email: string; made: Date }) {
  const t = useTranslations("security.save");
  const words = backupCodesText(t, useFormatter(), { email, made });
  return (
    <div data-print-sheet data-theme="light" className="hidden bg-paper p-8 print:block">
      <p className="text-title-lg text-ink">{words.title}</p>
      <p className="mt-2">{words.made}</p>
      <ul className="mt-6 grid w-fit grid-cols-2 gap-x-12 gap-y-3 text-lg text-ink tabular-nums">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <p className="mt-6">{t("sheetHow")}</p>
    </div>
  );
}
