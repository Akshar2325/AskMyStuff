import { ArrowUpRight, Heart } from "lucide-react";
import Link from "next/link";
import { MAKER } from "@/lib/content";
import { InkWordmark } from "./ink-wordmark";

const COLUMNS = [
  {
    title: "Explore",
    links: [
      { href: "/#how-it-works", label: "How it works" },
      { href: "/#whats-inside", label: "What’s inside" },
      { href: "/#questions", label: "Questions" },
    ],
  },
  {
    title: "Your files",
    links: [
      { href: "/sign-up", label: "Create account" },
      { href: "/sign-in", label: "Sign in" },
    ],
  },
  {
    title: "Fine print",
    links: [
      { href: "/privacy", label: "Privacy" },
      { href: "/terms", label: "Terms" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="mx-auto mt-24 max-w-7xl px-5 sm:px-8 lg:mt-32">
      <div className="grid gap-14 border-t border-hairline pt-14 lg:grid-cols-[6fr_7fr] lg:gap-20 lg:pt-20">
        <div>
          <p className="group text-display-xl text-ink">
            Made with{" "}
            <Heart
              className="inline size-[0.8em] -translate-y-[0.06em] fill-coral text-coral transition-transform duration-300 ease-out group-hover:scale-115 group-hover:-rotate-8 dark:fill-danger dark:text-danger"
              role="img"
              aria-label="love"
            />{" "}
            by{" "}
            <a href={MAKER.url} target="_blank" rel="author noopener">
              <span className="hover-highlight box-decoration-clone">{MAKER.name}</span>
            </a>
          </p>
          <ul className="mt-8 flex flex-wrap gap-x-8 gap-y-4">
            {MAKER.links.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  target="_blank"
                  rel="me noopener"
                  className="group inline-flex items-center gap-1.5 text-lg font-medium text-ink"
                >
                  <span className="border-b border-border-strong transition-colors duration-150 group-hover:border-ink">
                    {link.label}
                  </span>
                  <ArrowUpRight
                    className="size-4.5 text-quiet transition-transform duration-200 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ink"
                    strokeWidth={1.5}
                    aria-hidden
                  />
                </a>
              </li>
            ))}
          </ul>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-10 sm:grid-cols-3">
          {COLUMNS.map((column) => (
            <div key={column.title}>
              <h2 className="text-sm text-quiet">{column.title}</h2>
              <ul className="mt-4 grid gap-3">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="font-medium text-ink underline-offset-4 hover:underline"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      <div className="pt-16 pb-6 lg:pt-28 lg:pb-10">
        <InkWordmark />
      </div>
    </footer>
  );
}
