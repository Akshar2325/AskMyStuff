import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { guides } from "@/lib/docs";
import { publicPage } from "@/lib/seo";

export const generateMetadata = () => publicPage("/docs", "guides", { markdown: true });

export default async function GuidesPage() {
  const t = await getTranslations();
  return (
    <article className="mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:py-24">
      <h1 className="max-w-3xl text-display-xl">{t("docs.title")}</h1>
      <p className="mt-6 max-w-2xl text-lg leading-relaxed">{t("docs.intro")}</p>
      <ul className="mt-16 border-t border-hairline">
        {guides(t).map((guide) => (
          <li key={guide.href} className="border-b border-hairline">
            <Link
              href={guide.href}
              className="group grid gap-3 py-8 lg:grid-cols-[4fr_8fr] lg:gap-5"
            >
              <h2 className="text-title-lg underline-offset-4 group-hover:underline">
                {guide.title}
              </h2>
              <p className="flex max-w-2xl items-start justify-between gap-6 leading-relaxed">
                {guide.text}
                <ArrowRight
                  className="mt-1 size-5 shrink-0 text-quiet transition-transform duration-200 ease-out group-hover:translate-x-1 group-hover:text-ink"
                  strokeWidth={1.5}
                  aria-hidden
                />
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </article>
  );
}
