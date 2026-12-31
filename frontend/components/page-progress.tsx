"use client";

// The address as the browser shows it, with its language, because it is compared with one.
// eslint-disable-next-line no-restricted-imports
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * The bar at the top while the next page loads. It starts with the event from
 * instrumentation-client.ts and ends when the address changes. No browser tells how much of a page
 * is still to come, so the number is an estimate that slows down as it gets near the end.
 */
export function PageProgress() {
  const root = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLSpanElement>(null);
  const finish = useRef(() => {});
  const shown = useRef("");
  const path = usePathname();

  useEffect(() => {
    const bar = root.current!;
    let frame = 0;
    let giveUp = 0;
    const start = (event: Event) => {
      const url = new URL((event as CustomEvent<string>).detail, location.href);
      if (url.pathname === shown.current) return; // a section of this page
      finish.current();
      const began = performance.now();
      const grow = (now: number) => {
        const part = 95 * (1 - Math.exp((began - now) / 900));
        bar.style.setProperty("--part", `${part}%`);
        tag.current!.textContent = `${Math.round(part)}%`;
        frame = requestAnimationFrame(grow);
      };
      bar.dataset.state = "loading";
      grow(began);
      giveUp = window.setTimeout(finish.current, 15_000);
    };
    finish.current = () => {
      cancelAnimationFrame(frame);
      clearTimeout(giveUp);
      if (bar.dataset.state !== "loading") return;
      bar.style.removeProperty("--part");
      bar.dataset.state = "done";
      tag.current!.textContent = "100%";
    };
    window.addEventListener("pagestart", start);
    return () => {
      window.removeEventListener("pagestart", start);
      finish.current();
    };
  }, []);

  useEffect(() => {
    shown.current = path;
    finish.current();
  }, [path]);

  return (
    <div ref={root} className="page-progress" data-testid="page-progress" aria-hidden>
      <div className="page-progress-ink" />
      <span ref={tag} className="page-progress-tag" />
    </div>
  );
}
