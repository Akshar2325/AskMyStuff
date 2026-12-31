"use client";

import { useEffect } from "react";
import { hasSpaces, pieces } from "./line-breaks";

const WORD_END = "\u200c";

/**
 * Scroll effects for the landing page, chosen in the markup with data-fx. GSAP loads after the
 * page is usable, and never for people who ask for less motion.
 */
export function ScrollEffects() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let stop: (() => void) | undefined;
    let gone = false;
    load().then((start) => {
      if (!gone) stop = start();
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, []);
  return null;
}

async function load() {
  const [{ gsap }, { ScrollTrigger }, { SplitText }] = await Promise.all([
    import("gsap"),
    import("gsap/ScrollTrigger"),
    import("gsap/SplitText"),
    document.fonts.ready,
  ]);
  gsap.registerPlugin(ScrollTrigger, SplitText);

  // Without spaces, an unseen character shows where a word ends.
  const { lang } = document.documentElement;
  const unspaced = !hasSpaces(lang) && {
    wordDelimiter: WORD_END,
    prepareText: (text: string) => pieces(text, lang).join(WORD_END),
  };

  return () => {
    const all = (name: string) => gsap.utils.toArray<HTMLElement>(`[data-fx="${name}"]`);
    // On phones the paper panel covers the top half, so text is read lower on the screen.
    const wide = window.innerWidth >= 1024;
    const context = gsap.context(() => {
      // Headings rise out of the line they stand on.
      for (const element of all("title")) {
        SplitText.create(element, {
          type: "lines",
          mask: "lines",
          autoSplit: true,
          ...unspaced,
          onSplit: (split) => {
            // Room for the tails of letters such as g and p, and for the signs above Hindi ones.
            gsap.set(split.masks, {
              paddingBlock: "0.2em",
              marginBlock: "-0.2em",
            });
            return gsap.from(split.lines, {
              yPercent: 125,
              duration: 0.9,
              ease: "power3.out",
              stagger: 0.09,
              scrollTrigger: { trigger: element, start: "top 92%" },
            });
          },
        });
      }
      // The words of a step are inked in as they reach the reading line.
      for (const element of all("words")) {
        SplitText.create(element, {
          type: "words",
          autoSplit: true,
          ...unspaced,
          onSplit: (split) =>
            gsap.from(split.words, {
              opacity: 0.2,
              stagger: 0.05,
              ease: "none",
              scrollTrigger: {
                trigger: element,
                start: wide ? "top 82%" : "top 96%",
                end: wide ? "bottom 52%" : "bottom 78%",
                scrub: 0.4,
              },
            }),
        });
      }
      // The number of a step rolls in ahead of its title.
      for (const element of all("count")) {
        gsap.from(element, {
          yPercent: 60,
          rotation: -35,
          opacity: 0,
          duration: 0.7,
          ease: "back.out(1.8)",
          scrollTrigger: { trigger: element, start: "top 90%" },
        });
      }
      // Rows arrive one after the other, the way the app shows its steps.
      for (const element of all("rows")) {
        gsap.from(element.children, {
          x: -28,
          opacity: 0,
          duration: 0.6,
          ease: "power3.out",
          stagger: 0.16,
          scrollTrigger: { trigger: element, start: "top 78%" },
        });
      }
      // Large cards settle onto the page.
      for (const element of all("grow")) {
        gsap.from(element, {
          scale: 0.92,
          y: 60,
          ease: "none",
          scrollTrigger: { trigger: element, start: "top bottom", end: "top 45%", scrub: 0.5 },
        });
      }
      // Three cards start as one stack and are dealt out.
      for (const element of all("fan")) {
        const cards = gsap.utils.toArray<HTMLElement>(element.children);
        const middle = (cards.length - 1) / 2;
        gsap.from(cards, {
          xPercent: (i) => (wide ? (middle - i) * 88 : 0),
          y: (i) => (wide ? 40 + i * 12 : 60),
          rotation: (i) => (wide ? (i - middle) * 9 : i % 2 ? 3 : -3),
          ease: "power1.out",
          scrollTrigger: { trigger: element, start: "top 92%", end: "top 38%", scrub: 0.6 },
        });
      }
    });
    return () => context.revert();
  };
}
