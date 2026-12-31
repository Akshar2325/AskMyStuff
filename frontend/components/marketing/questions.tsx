import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { InstallButton } from "@/components/install-button";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { questions } from "@/lib/content";

/** Native <details>, so every answer is in the HTML for search engines and find-in-page. */
export function Questions() {
  const t = useTranslations();
  return (
    <section
      id="questions"
      className="mx-auto grid max-w-7xl gap-10 px-5 py-24 sm:px-8 lg:grid-cols-[5fr_7fr]"
    >
      <h2 data-fx="title" className="text-display-xl">
        {t("questions.title")}
      </h2>
      <div className="border-t border-hairline">
        {questions(t).map((item, index) => (
          <details
            key={item.question}
            name="questions"
            open={index === 0}
            className="group border-b border-hairline"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-title-sm text-ink [&::-webkit-details-marker]:hidden">
              <h3>{item.question}</h3>
              <Plus
                className="size-5 shrink-0 text-quiet transition-transform duration-200 group-open:rotate-45"
                strokeWidth={1.5}
                aria-hidden
              />
            </summary>
            <p className="max-w-2xl pb-6 leading-relaxed">{item.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function Closing() {
  const t = useTranslations();
  return (
    <section className="mx-auto max-w-7xl px-5 sm:px-8">
      {/* A dark card in both themes, so everything inside uses the dark colours. */}
      <div
        data-theme="dark"
        data-fx="grow"
        className="flex flex-col items-start gap-8 rounded-lg border border-hairline bg-surface-soft p-6 text-body sm:p-12 lg:flex-row lg:items-end lg:justify-between lg:p-16"
      >
        <div>
          <h2 className="max-w-2xl text-display-xl">{t("closing.title")}</h2>
          <p className="mt-4 text-lg">{t("closing.text")}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link href="/sign-up">{t("landing.upload")}</Link>
          </Button>
          <InstallButton size="lg" variant="secondary" />
        </div>
      </div>
    </section>
  );
}
