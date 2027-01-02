"use client";

import { type CSSProperties, useEffect, useRef, useSyncExternalStore } from "react";
import { LETTERS } from "./letters";

// Not "pointerdown": the page would move before the button comes up, and the click would be lost.
const SKIP = ["click", "keydown", "wheel", "touchmove"];
const OVER = "introend";

/** False while the intro plays. Heavy work waits for this, so that it does not disturb the intro. */
export const useIntroOver = () =>
  useSyncExternalStore(
    (notify) => {
      window.addEventListener(OVER, notify);
      return () => window.removeEventListener(OVER, notify);
    },
    () => document.documentElement.dataset.intro === undefined,
    () => false,
  );

/**
 * Plays once when the landing page is loaded or reloaded. The CSS in globals.css does all of it, so
 * it starts before React and the page is ready behind it. This clears up afterwards, so that coming
 * back to the page by a link does not play it again, and lets an impatient visitor skip it.
 */
export function Intro() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const playing = root.current!.getAnimations({ subtree: true });
    const skip = () => playing.forEach((animation) => animation.finish());
    SKIP.forEach((name) => window.addEventListener(name, skip, { once: true, passive: true }));
    Promise.allSettled(playing.map((animation) => animation.finished)).then(() => {
      delete document.documentElement.dataset.intro;
      window.dispatchEvent(new Event(OVER));
      SKIP.forEach((name) => window.removeEventListener(name, skip));
    });
  }, []);
  return (
    <div ref={root} className="intro" aria-hidden>
      {LETTERS.map(({ letter, pen }, i) => {
        const side = i % 2 ? 1 : -1;
        const style = {
          "--i": i,
          "--pen": `var(${pen})`,
          "--x": `${(i - 4.5) * -9}vw`,
          "--y": `${side * 80}vh`,
          "--turn": `${side * (70 + ((i * 47) % 90))}deg`,
          "--leave": `${side * 100}%`,
        };
        return (
          <span key={i} className="intro-card" style={style as CSSProperties}>
            {letter}
          </span>
        );
      })}
    </div>
  );
}
