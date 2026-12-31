"use client";

import { useState } from "react";
import { CodeInput } from "@/components/code-input";
import { Field } from "./field";

/** Six digits from an app. The form sends itself once they are all there. */
export function CodeField({
  label = "6-digit code",
  autoFocus = false,
  ref,
}: {
  label?: string;
  autoFocus?: boolean;
  ref?: React.Ref<HTMLInputElement>;
}) {
  const [code, setCode] = useState("");
  return (
    <CodeInput ref={ref} label={label} value={code} onChange={setCode} autoFocus={autoFocus} />
  );
}

/** One of the codes someone printed or saved. */
export function BackupCodeField(props: Partial<React.ComponentProps<typeof Field>>) {
  return (
    <Field
      label="Backup code"
      name="code"
      placeholder="xxxx-xxxx-xxxx"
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
