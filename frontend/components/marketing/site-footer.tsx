import { ArrowUpRight, Heart } from "lucide-react";
import { useTranslations } from "next-intl";
import { LanguageList } from "@/components/language-switcher";
import { Link } from "@/i18n/navigation";
import { MAKER } from "@/lib/content";
import { InkWordmark } from "./ink-wordmark";

const COLUMNS = [
  {
    title: "explore",
    links: [
      { href: "/#how-it-works", label: "how" },
      { href: "/#whats-inside", label: "inside" },
      { href: "/tour", label: "tour" },
      { href: "/#questions", label: "questions" },
      { href: "/docs", label: "guides" },
    ],
  },
  {
    title: "yourFiles",
    links: [
      { href: "/sign-up", label: "createAccount" },
      { href: "/sign-in", label: "signIn" },
    ],
  },
  {
    title: "finePrint",
    links: [
      { href: "/privacy", label: "privacy" },
      { href: "/terms", label: "terms" },
    ],
  },
] as const;

export function SiteFooter() {
  const t = useTranslations("footer");
  return (
    <footer className="mt-24 px-5 sm:px-8 lg:mt-32">
      <div className="mx-auto grid max-w-304 gap-14 border-t border-hairline pt-14 lg:grid-cols-[6fr_7fr] lg:gap-20 lg:pt-20">
        <div>
          <p className="group text-display-xl text-ink">
            {t.rich("madeBy", {
              heart: () => (
                <Heart
                  className="inline size-[0.8em] -translate-y-[0.06em] fill-coral text-coral transition-transform duration-300 ease-out group-hover:scale-115 group-hover:-rotate-8 dark:fill-danger dark:text-danger"
                  role="img"
                  aria-label={t("love")}
                />
              ),
              maker: () => (
                <a href={MAKER.url} target="_blank" rel="author noopener">
                  <span className="hover-highlight box-decoration-clone">{MAKER.name}</span>
                </a>
              ),
            })}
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
                    {t(link.label)}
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
        <nav aria-label={t("label")} className="grid grid-cols-2 gap-10 sm:grid-cols-3">
          {COLUMNS.map((column) => (
            <div key={column.title}>
              <h2 className="text-sm text-quiet">{t(column.title)}</h2>
              <ul className="mt-4 grid gap-3">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="font-medium text-ink underline-offset-4 hover:underline"
                    >
                      {t(link.label)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      <LanguageList
        className="mx-auto mt-14 max-w-304 gap-x-6 gap-y-3 text-sm"
        linkClassName="text-quiet underline-offset-4 hover:text-ink hover:underline aria-[current]:font-medium aria-[current]:text-ink"
      />
      <div className="pt-12 lg:pt-20">
        <InkWordmark />
      </div>
    </footer>
  );
}
