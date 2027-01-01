/**
 * Which addresses show the whole website, and which are a domain that someone connected for their
 * shared chats. Used by proxy.ts, by the rules in next.config.ts and by the pages, so they agree.
 */
const site = process.env.NEXT_PUBLIC_SITE_URL;

/**
 * The one address at which CNAMEs.dev reaches us for all these domains. Vercel only answers for names
 * that it knows, so each visit arrives with this name, and the real one is in a header. Like every
 * address that is not the website's own, it shows shared chats and nothing else.
 */
const SHARE_ORIGIN = process.env.NEXT_PUBLIC_SHARE_ORIGIN_HOST?.toLowerCase();
/** The same as CUSTOMER_HOST in backend/app/domains/service.py. */
export const CUSTOMER_HOST = "x-askmystuff-customer-host";
const DOMAIN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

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

if (SHARE_ORIGIN && (!site || new RegExp(`^(?:${MAIN_HOSTS})$`).test(SHARE_ORIGIN))) {
  throw new Error("NEXT_PUBLIC_SHARE_ORIGIN_HOST must be a name of its own, not the website's.");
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

/**
 * The domain that a visitor sees. The header counts only at the address for CNAMEs.dev. Anyone can send
 * it there, and gains nothing: it only says which shared chats to look for, and those are public.
 */
export function shareDomain(host: string | null, header: string | null): string | null {
  const domain = ownDomain(host);
  if (!domain || domain !== SHARE_ORIGIN) return domain;
  const name = header?.trim().toLowerCase() ?? "";
  return DOMAIN.test(name) && ownDomain(name) && name !== SHARE_ORIGIN ? name : domain;
}
