"use client";

import { useEffect } from "react";
import { hasSpaces, pieces } from "./line-breaks";

const WORD_END = "\u200c";
/** In milliseconds: fewer than about 42 frames a second. */
const SLOW_FRAME = 24;
const SLOW_FRAMES = 8;

/**
 * Scroll effects for the landing page, chosen in the markup with data-fx, and a wheel that glides
 * instead of jumping. Both load after the page is usable, and never for people who ask for less motion.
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
  const [{ gsap }, { ScrollTrigger }, { SplitText }, { default: Lenis }] = await Promise.all([
    import("gsap"),
    import("gsap/ScrollTrigger"),
    import("gsap/SplitText"),
    import("lenis"),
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
        // Without this the browser draws the whole card again for every size in between.
        gsap.set(element, { willChange: "transform" });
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

    const stopGliding = glide(gsap, ScrollTrigger.update, Lenis);
    return () => {
      stopGliding();
      context.revert();
    };
  };
}

/**
 * Makes the page follow the wheel and the touchpad smoothly. Fingers, the keyboard and links to a section
 * scroll as always. Returns how to stop it.
 */
function glide(
  { ticker }: typeof import("gsap").gsap,
  onScroll: () => void,
  Lenis: typeof import("lenis").default,
) {
  const lenis = new Lenis({
    lerp: 0.12,
    smoothKeyboard: false,
    // An open menu or window holds the page behind it still.
    prevent: () => document.body.hasAttribute("data-scroll-locked"),
  });
  lenis.on("scroll", onScroll);

  let slow = 0;
  const step = (seconds: number, milliseconds: number) => {
    lenis.raf(seconds * 1000);
    if (lenis.isScrolling !== "smooth") return;
    // On a slow device the browser scrolls better alone: it does not wait for the page to be drawn.
    slow = milliseconds > SLOW_FRAME ? slow + 1 : Math.max(0, slow - 1);
    if (slow === SLOW_FRAMES) stop();
  };
  // A link to a section, or a key such as End, would be pulled back while the page still glides.
  const halt = () => lenis.reset();
  const stop = () => {
    ticker.remove(step);
    window.removeEventListener("click", halt, true);
    window.removeEventListener("keydown", halt, true);
    lenis.destroy();
  };
  ticker.add(step);
  window.addEventListener("click", halt, true);
  window.addEventListener("keydown", halt, true);
  return stop;
}
