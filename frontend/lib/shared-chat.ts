import { headers } from "next/headers";
import { cache } from "react";
import type { SharedChat } from "./types";

/** A free server that slept needs about a minute. Until then the page says so and tries again. */
const PATIENCE = 8_000;

/**
 * Why there is nothing to read. "off" is also the answer for a link that never was. Only "waking" is
 * worth waiting for. Anything else that goes wrong is "broken".
 */
export type NoChat = "off" | "busy" | "waking" | "broken";

const REASONS: Record<number, NoChat> = {
  404: "off",
  429: "busy",
  // From the proxy in front of a server that is not there yet.
  502: "waking",
  503: "waking",
  504: "waking",
};

/** Read on the server. `cache` lasts for one request: the page and its metadata ask only once. */
export const loadSharedChat = cache(async (token: string): Promise<SharedChat | NoChat> => {
  if (!/^[\w-]+$/.test(token)) return "off";
  // The API limits visits per address, and without this every visitor would have ours.
  const visitor = (await headers()).get("x-forwarded-for");
  try {
    const response = await fetch(`${process.env.API_URL}/api/v1/shares/${token}`, {
      cache: "no-store",
      headers: visitor ? { "X-Forwarded-For": visitor } : undefined,
      signal: AbortSignal.timeout(PATIENCE),
    });
    if (response.ok) return await response.json();
    return REASONS[response.status] ?? "broken";
  } catch (error) {
    // No answer in time, or none at all. An answer that makes no sense is something else.
    return error instanceof SyntaxError ? "broken" : "waking";
  }
});
