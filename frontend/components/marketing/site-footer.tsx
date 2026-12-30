import Link from "next/link";
import { Logo } from "@/components/logo";

const LINKS = [
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#questions", label: "Questions" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/sign-in", label: "Sign in" },
];

export function SiteFooter() {
  return (
    <footer className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-12 sm:px-8 md:flex-row md:items-center md:justify-between">
      <Logo />
      <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
        {LINKS.map((link) => (
          <Link key={link.href} href={link.href} className="hover:text-ink hover:underline">
            {link.label}
          </Link>
        ))}
      </nav>
    </footer>
  );
}
