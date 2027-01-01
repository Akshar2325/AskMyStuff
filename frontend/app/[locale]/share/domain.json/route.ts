import { sharedOn } from "@/lib/shared-chat";

/**
 * Says which domain this page thinks it is on. The API asks for it at https://<domain> before it calls
 * a domain "working", so DNS, the certificate and the name that comes along with a visit are all
 * right then. See `opens` in backend/app/domains/service.py.
 */
export async function GET() {
  const answer = { site: "askmystuff", domain: await sharedOn() };
  return Response.json(answer, { headers: { "Cache-Control": "no-store" } });
}
