"use client";

import { useEffect, useRef } from "react";
import { NAME } from "@/lib/content";

/**
 * Plays once when the landing page is loaded or reloaded. The CSS in globals.css does all of it, so
 * it starts before React and the page is ready behind it. This only clears up afterwards, so that
 * coming back to the page by a link does not play it again.
 */
export function Intro() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const playing = root.current!.getAnimations({ subtree: true });
    Promise.allSettled(playing.map((animation) => animation.finished)).then(() => {
      delete document.documentElement.dataset.intro;
    });
  }, []);
  return (
    <div ref={root} className="intro" aria-hidden>
      <div className="intro-ink" />
      <div className="intro-word">
        {[...NAME].map((letter, index) => (
          <span key={index}>{letter}</span>
        ))}
      </div>
    </div>
  );
}
