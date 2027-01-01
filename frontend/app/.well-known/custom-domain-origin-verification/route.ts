import { headers } from "next/headers";
import { ownDomain, SHARE_ORIGIN } from "@/lib/hosts";

/** Shows Custom Domain API that this address is ours. Everyone may see the text, it is no secret. */
export async function GET() {
  const token = process.env.CUSTOM_DOMAIN_ORIGIN_TOKEN?.trim();
  const host = ownDomain((await headers()).get("host"));
  if (!token || !host || host !== SHARE_ORIGIN) return new Response(null, { status: 404 });
  return new Response(token, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
