"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type Messages, NextIntlClientProvider } from "next-intl";
import { Tooltip } from "radix-ui";
import { useState } from "react";
import { Toaster } from "sonner";
import type { Language } from "@/i18n/languages";
import { ApiError } from "@/lib/api";
import { useTheme } from "@/lib/theme";

/** Times are shown in the time zone of the reader. */
const { timeZone } = Intl.DateTimeFormat().resolvedOptions();

export function Providers({
  language,
  words,
  children,
}: {
  language: Language;
  /** The parts of messages/ that every page needs. <Words> adds more. */
  words: Partial<Messages>;
  children: React.ReactNode;
}) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 10_000,
            // Only a missing server is worth another try. A 404 will not change.
            retry: (count, error) =>
              count < 2 && (!(error instanceof ApiError) || error.code === "unavailable"),
          },
        },
      }),
  );
  const theme = useTheme();
  return (
    <NextIntlClientProvider locale={language} messages={words} timeZone={timeZone}>
      <QueryClientProvider client={client}>
        <Tooltip.Provider delayDuration={300}>{children}</Tooltip.Provider>
        <Toaster
          theme={theme}
          position="top-center"
          containerAriaLabel={words.common?.notifications}
          toastOptions={{
            classNames: {
              toast: "!rounded-lg !border-hairline !bg-canvas !font-sans !text-ink !shadow-md",
              description: "!text-body",
            },
          }}
        />
      </QueryClientProvider>
    </NextIntlClientProvider>
  );
}
