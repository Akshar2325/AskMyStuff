import { PREFIXES } from "@/i18n/languages";

const LANGUAGE = new RegExp(`^/(${PREFIXES})(?=/)`);

/**
 * Only follow ?next= to our own pages, so a link cannot send people to another site. The answer has
 * no language, because the router of i18n/navigation.ts adds it.
 */
export function safeNext(next: string | null): string {
  const path = next?.replace(LANGUAGE, "");
  return path && /^\/app(?![^/?#])/.test(path) && !path.includes("\\") ? path : "/app";
}
