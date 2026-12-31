import { Link } from "@/i18n/navigation";
import { NAME } from "@/lib/content";
import { cn } from "@/lib/utils";

/** A page with one line highlighted, which is what the product does. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 24" className={cn("h-6 w-5", className)} aria-hidden>
      <path d="M1 1h12l6 6v16H1z" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M4 11h12v4.500H4z" className="fill-yellow" />
      <path d="M4.500 7.500h5M4.500 19h8" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function Logo({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link
      href={href}
      className={cn("inline-flex items-center gap-2 text-lg font-medium text-ink", className)}
    >
      <Mark />
      {NAME}
    </Link>
  );
}
