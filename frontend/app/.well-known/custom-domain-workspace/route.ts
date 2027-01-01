import { headers } from "next/headers";
import { ASSERTION, visitFor } from "@/lib/hosts";

/**
 * Custom Domain API asks this through each domain, before the domain goes live and every few hours after
 * that, to see that we know whose page to show. It is answered here and not by the API of this website:
 * that one may sleep, and no answer would switch the domain off.
 */
export async function GET() {
  const request = await headers();
  const visit = visitFor(request.get("host"), request.get(ASSERTION));
  if (!visit) return new Response(null, { status: 404 });
  return Response.json(
    { reference: visit.domain, application: visit.app },
    { headers: { "Cache-Control": "no-store" } },
  );
}
