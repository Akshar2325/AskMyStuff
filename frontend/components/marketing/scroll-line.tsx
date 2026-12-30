"use client";

import { useEffect, useRef } from "react";

const STEPS = 13;

/** The page of app/icon.svg, a little larger, highlighted from the top down to `part`. */
const tabIcon = (part: number) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#181d26"/><clipPath id="page"><path d="M6 3h13l7 7v19H6z"/></clipPath><g clip-path="url(#page)"><path d="M0 0h32v32H0z" fill="#fff"/><path d="M0 3h32v${26 * part}H0z" fill="#f4d35e"/></g></svg>`,
  )}`;

/**
 * How far down the landing page someone is: a line along the top of the window, and the page in the
 * browser tab, which is the only part of the browser's own bar that a website can draw.
 */
export function ScrollLine() {
  const line = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    const original = icon?.href ?? "";
    let drawn = 0;

    const update = () => {
      const { scrollHeight, clientHeight } = document.documentElement;
      const part = Math.min(1, Math.max(0, scrollY / Math.max(1, scrollHeight - clientHeight)));
      line.current?.style.setProperty("--part", `${part * 100}%`);
      const step = Math.round(part * STEPS);
      if (!icon || step === drawn) return;
      icon.href = step ? tabIcon(step / STEPS) : original;
      drawn = step;
    };

    // The page gets longer or shorter when a question is opened.
    const resized = new ResizeObserver(update);
    resized.observe(document.body);
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      resized.disconnect();
      window.removeEventListener("scroll", update);
      if (icon) icon.href = original;
    };
  }, []);

  return <div ref={line} className="scroll-line" data-testid="scroll-line" aria-hidden />;
}
