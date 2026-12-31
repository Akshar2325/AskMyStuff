import type { Messages } from "next-intl";
import { getMessages } from "next-intl/server";
import { MoreWords } from "./more-words";

type Part = keyof Messages;

/** Parts of messages/ that every page may need in the browser. */
const EVERYWHERE: Part[] = ["common", "crash", "language", "theme"];

export async function pickWords(parts: Part[] = EVERYWHERE): Promise<Partial<Messages>> {
  const all = await getMessages();
  return Object.fromEntries(parts.map((part) => [part, all[part]]));
}

/**
 * Sends parts of messages/ to the browser, for the client components inside it. Each area of the site
 * asks only for what it shows. Server components have every word and need no <Words>.
 */
export async function Words({ of, children }: { of: Part[]; children: React.ReactNode }) {
  return <MoreWords words={await pickWords(of)}>{children}</MoreWords>;
}
