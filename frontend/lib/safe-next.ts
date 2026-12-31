/** Only follow ?next= to our own pages, so a link cannot send people to another site. */
export function safeNext(next: string | null): string {
  return next && /^\/(app|connect)(?![^/?#])/.test(next) && !next.includes("\\") ? next : "/app";
}
