import { Hero } from "@/components/marketing/hero";
import { HowItWorks } from "@/components/marketing/how-it-works";
import { Refusal, WhatsInside } from "@/components/marketing/inside";
import { Closing, Questions } from "@/components/marketing/questions";

export default function LandingPage() {
  return (
    <>
      <Hero />
      <HowItWorks />
      <Refusal />
      <WhatsInside />
      <Questions />
      <Closing />
    </>
  );
}
