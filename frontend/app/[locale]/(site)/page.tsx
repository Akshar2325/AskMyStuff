import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Refusal, WhatsInside } from "@/components/marketing/inside";
import { Intro } from "@/components/marketing/intro";
import { Closing, Questions } from "@/components/marketing/questions";
import { ScrollEffects } from "@/components/marketing/scroll-effects";
import { ScrollLine } from "@/components/marketing/scroll-line";
import { Story } from "@/components/marketing/story";
import { TourTeaser } from "@/components/marketing/tour";
import { Words } from "@/i18n/words";
import { publicPage, structuredData } from "@/lib/seo";

export const generateMetadata = (): Promise<Metadata> =>
  publicPage("/", "site", { markdown: true });

export default async function LandingPage() {
  const facts = structuredData(await getTranslations(), await getLocale());
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(facts).replace(/</g, "\\u003c"),
        }}
      />
      <Intro />
      <ScrollLine />
      <Words of={["landing", "paper"]}>
        <Story />
        <Refusal />
        <WhatsInside />
      </Words>
      <TourTeaser />
      <Questions />
      <Closing />
      <ScrollEffects />
    </>
  );
}
