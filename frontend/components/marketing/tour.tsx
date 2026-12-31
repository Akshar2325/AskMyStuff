import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { pictures } from "@/lib/pictures";
import { Picture } from "./picture";

/** On the landing page: a computer and two phones, all of the same height. */
export function TourTeaser() {
  const t = useTranslations();
  const { shots, phones } = pictures(t);
  return (
    <section className="mx-auto max-w-7xl px-5 pt-24 sm:px-8 lg:pt-32">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <h2 data-fx="title" className="max-w-2xl text-display-xl">
          {t("landing.tour.title")}
        </h2>
        <Button asChild size="lg" variant="secondary">
          <Link href="/tour">{t("landing.tour.link")}</Link>
        </Button>
      </div>
      <div className="mt-10 grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-[3.28fr_1fr_1fr]">
        <Picture picture={shots[0]} className="col-span-2 lg:col-span-1" />
        <Picture picture={phones[0]} />
        <Picture picture={phones[2]} />
      </div>
    </section>
  );
}
