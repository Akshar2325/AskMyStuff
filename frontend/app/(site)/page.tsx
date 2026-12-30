import { Refusal, WhatsInside } from "@/components/marketing/inside";
import { Intro } from "@/components/marketing/intro";
import { Closing, Questions } from "@/components/marketing/questions";
import { ScrollEffects } from "@/components/marketing/scroll-effects";
import { ScrollLine } from "@/components/marketing/scroll-line";
import { Story } from "@/components/marketing/story";
import { DESCRIPTION } from "@/lib/content";
import { publicPage, structuredData } from "@/lib/seo";

export const metadata = publicPage("/", null, DESCRIPTION);

export default function LandingPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
        }}
      />
      <Intro />
      <ScrollLine />
      <Story />
      <Refusal />
      <WhatsInside />
      <Questions />
      <Closing />
      <ScrollEffects />
    </>
  );
}
