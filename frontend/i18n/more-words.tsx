"use client";

import { type Messages, NextIntlClientProvider, useLocale, useMessages } from "next-intl";
import { useMemo } from "react";

/** The browser's half of words.tsx: adds these words to the ones from further up the page. */
export function MoreWords({
  words,
  children,
}: {
  words: Partial<Messages>;
  children: React.ReactNode;
}) {
  const language = useLocale();
  const outer = useMessages();
  const all = useMemo(() => ({ ...outer, ...words }), [outer, words]);
  return (
    <NextIntlClientProvider locale={language} messages={all}>
      {children}
    </NextIntlClientProvider>
  );
}
