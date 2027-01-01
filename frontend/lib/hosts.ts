/**
 * Which addresses show the whole website, and which are a domain that someone connected for their
 * shared chats. Used by proxy.ts, by the rules in next.config.ts and by the pages, so they agree.
 */
const site = process.env.NEXT_PUBLIC_SITE_URL;

// A single, dedicated origin hostname is attached to the hosting platform. It must never
// serve the authenticated application, even if a request omits the forwarded customer host.
const shareOrigin = process.env.NEXT_PUBLIC_SHARE_ORIGIN_HOST?.toLowerCase();

/**
 * Besides the site's own address: previews at Vercel, and names that nobody can connect because they
 * mean something only on one computer or in one network. A site that was built without its address
 * shows itself everywhere.
 */
const MAIN_HOSTS = site
  ? [
      new URL(site).hostname.replaceAll(".", "\\."),
      "[^.]*",
      "[\\d.]+",
      "\\[.*",
      ".*\\.(?:vercel\\.app|local|localhost|lan|internal|home\\.arpa)",
    ].join("|")
  : ".*";

if (shareOrigin && (!site || new RegExp(`^(?:${MAIN_HOSTS})$`).test(shareOrigin))) {
  throw new Error("The share origin must be a dedicated hostname, not the main site or a preview.");
}

/**
 * Every other host, as the text of a pattern for the rules in next.config.ts. Vercel checks those, and
 * does not say in detail how. So they name the hosts to close something on, instead of the hosts to
 * leave alone: a misunderstanding could then never close the website itself.
 */
export const OTHER_HOSTS = `^(?!(?:${MAIN_HOSTS})$).+$`;
const OTHER = new RegExp(OTHER_HOSTS);

/** The name of the domain when a page is not on the website itself, else null. */
export function ownDomain(host: string | null): string | null {
  const name = (host ?? "").replace(/:\d+$/, "").toLowerCase();
  return OTHER.test(name) ? name : null;
}

/** Resolve a visitor behind a fixed-host proxy, but only on the dedicated share origin.
 * The supplied name is a public-share lookup key, never proof of ownership or authorization.
 */
export function shareDomain(host: string | null, forwarded: string | null): string | null {
  const domain = ownDomain(host);
  if (!domain || domain !== shareOrigin) return domain;
  const name = forwarded?.toLowerCase() ?? "";
  // Reject lists, ports, malformed hostnames, and first-party hosts.
  const valid =
    /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(
      name,
    );
  return valid && ownDomain(name) && name !== shareOrigin ? name : domain;
}
