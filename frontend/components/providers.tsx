"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Tooltip } from "radix-ui";
import { useState } from "react";
import { Toaster } from "sonner";
import { ApiError } from "@/lib/api";
import { useTheme } from "@/lib/theme";

export function Providers({ children }: { children: React.ReactNode }) {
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
    <QueryClientProvider client={client}>
      <Tooltip.Provider delayDuration={300}>{children}</Tooltip.Provider>
      <Toaster
        theme={theme}
        position="top-center"
        toastOptions={{
          classNames: {
            toast: "!rounded-lg !border-hairline !bg-canvas !font-sans !text-ink !shadow-md",
            description: "!text-body",
          },
        }}
      />
    </QueryClientProvider>
  );
}
