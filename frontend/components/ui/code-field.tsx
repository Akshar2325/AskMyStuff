"use client";

import { Field } from "./field";

/** Six digits from an app. The form sends itself once they are all there. */
export function CodeField(props: Partial<React.ComponentProps<typeof Field>>) {
  return (
    <Field
      label="6-digit code"
      name="code"
      inputMode="numeric"
      autoComplete="one-time-code"
      // Apps show a space in the middle, so it may be typed or pasted too.
      pattern="\s*[0-9]{3}\s*[0-9]{3}\s*"
      title="Six digits"
      required
      className="h-14 text-center text-2xl tracking-[0.35em] tabular-nums sm:text-2xl"
      onChange={(event) => {
        if (/^\s*\d{3}\s*\d{3}\s*$/.test(event.target.value)) event.target.form?.requestSubmit();
      }}
      {...props}
    />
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
