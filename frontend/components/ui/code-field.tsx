"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { CodeInput } from "@/components/code-input";
import { Field } from "./field";

/** Six digits from an app. The form sends itself once they are all there. */
export function CodeField({
  label,
  autoFocus = false,
  ref,
}: {
  label?: string;
  autoFocus?: boolean;
  ref?: React.Ref<HTMLInputElement>;
}) {
  const t = useTranslations("common");
  const [code, setCode] = useState("");
  return (
    <CodeInput
      ref={ref}
      label={label ?? t("sixDigits")}
      value={code}
      onChange={setCode}
      autoFocus={autoFocus}
    />
  );
}

/** What a backup code looks like. */
const SHAPE = "xxxx-xxxx-xxxx";

/** One of the codes someone printed or saved. */
export function BackupCodeField(props: Partial<React.ComponentProps<typeof Field>>) {
  const t = useTranslations("common");
  return (
    <Field
      label={t("backupCode")}
      name="code"
      placeholder={SHAPE}
      autoComplete="off"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      maxLength={40}
      required
      className="h-14 text-center text-lg tracking-widest sm:text-lg"
      {...props}
    />
  );
}
