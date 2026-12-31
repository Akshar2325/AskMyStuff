import type { ShareLook } from "@/lib/types";

/** Whose page this is: their logo and name, or else the domain. Also drawn in Settings. */
export function ShownName({ look, domain }: { look?: ShareLook; domain: string }) {
  const name = look?.name ?? (look?.logo ? null : domain);
  return (
    <p className="flex min-w-0 items-center gap-3 text-base font-medium text-ink">
      {look?.logo && (
        // Next.js would load and keep it, and it has the right size already. Most logos are made for
        // a white ground, so in the dark it stands on paper.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={look.logo}
          alt={name ? "" : domain}
          className="h-8 max-w-40 rounded-xs object-contain dark:h-9 dark:bg-paper dark:p-1"
        />
      )}
      {name && <span className="truncate">{name}</span>}
    </p>
  );
}
