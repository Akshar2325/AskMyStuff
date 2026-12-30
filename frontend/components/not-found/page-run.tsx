"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { type Colors, draw, type Scrap, tear } from "./draw";
import { dive, GOAL, jump, letGo, newRun, score, step } from "./run";

const BEST = "page-run-best";
/** How much of the desk is in view. A phone shows it smaller, so there is time to see what comes. */
const NARROWEST = 520;
const WIDEST = 960;
/** The panel takes the next colour every 101 points, so 404 is the start of the fifth. */
const SURFACES = ["mint", "peach", "cream", "mustard"];

function readBest() {
  try {
    return Number(localStorage.getItem(BEST)) || 0;
  } catch {
    return 0;
  }
}

/** A page that got away. Space, an arrow key or a tap makes it jump. */
export function PageRun() {
  const panel = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const points = useRef<HTMLSpanElement>(null);
  const begin = useRef(() => {});
  const [view, setView] = useState({ state: "ready", score: 0, best: 0, home: false });

  useEffect(() => {
    const canvas = canvasRef.current!;
    const pen = canvas.getContext("2d")!;
    let run = newRun();
    let scraps: Scrap[] = [];
    let squash = 0;
    let colors: Colors;
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = 0;
    let endedAt = 0;

    const setUp = () => {
      const style = getComputedStyle(canvas);
      const read = (name: string) => style.getPropertyValue(name).trim();
      colors = {
        ink: read("--color-ink"),
        paper: read("--color-paper"),
        outline: read("--color-on-yellow"),
        pens: {
          yellow: read("--pen-yellow"),
          coral: read("--pen-coral"),
          mint: read("--pen-mint"),
          peach: read("--pen-peach"),
          blue: read("--pen-blue"),
        },
      };
      const sharp = Math.min(window.devicePixelRatio, 2);
      width = Math.min(WIDEST, Math.max(NARROWEST, canvas.clientWidth));
      const scale = canvas.clientWidth / width;
      height = canvas.clientHeight / scale;
      canvas.width = canvas.clientWidth * sharp;
      canvas.height = canvas.clientHeight * sharp;
      pen.setTransform(scale * sharp, 0, 0, scale * sharp, 0, 0);
      draw(pen, run, scraps, squash, colors, width, height);
    };

    const tick = (now: number) => {
      // A slow frame or a hidden tab must not throw the page into something.
      const time = Math.min((now - last) / 1000, 1 / 30);
      last = now;
      for (const what of step(run, time, width + 20)) {
        scraps.push(...tear(what, run, colors));
        if (what === "land") squash = 1;
        if (what === "home") setView((old) => ({ ...old, home: true }));
        if (what === "hit") {
          endedAt = now;
          const got = score(run);
          const best = Math.max(got, readBest());
          try {
            localStorage.setItem(BEST, String(best));
          } catch {
            // Storage can be blocked. The game works without a best score.
          }
          setView({ state: "over", score: got, best, home: got >= GOAL });
        }
      }
      squash = Math.max(0, squash - time * 7);
      // Crumpled in the air: it still has to come down.
      if (run.state === "over") run.height = Math.max(0, run.height - 420 * time);
      for (const scrap of scraps) {
        scrap.x += scrap.dx * time;
        scrap.y = Math.max(0, scrap.y + scrap.dy * time);
        scrap.dy -= 900 * time;
        scrap.left -= time;
      }
      scraps = scraps.filter((scrap) => scrap.left > 0);
      const got = score(run);
      points.current!.textContent = String(got);
      const surface = SURFACES[Math.floor(got / 101) % SURFACES.length];
      panel.current!.style.backgroundColor = `var(--color-${surface})`;
      draw(pen, run, scraps, squash, colors, width, height);
      frame =
        run.state === "running" || run.height || scraps.length ? requestAnimationFrame(tick) : 0;
    };

    begin.current = () => {
      // Someone still hammering the key should see the result first.
      if (run.state === "running" || performance.now() - endedAt < 450) return;
      run = newRun("running");
      jump(run);
      setView({ state: "running", score: 0, best: 0, home: false });
      last = performance.now();
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const press = () => (run.state === "running" ? jump(run) : begin.current());

    const onKeyDown = (event: KeyboardEvent) => {
      const up = event.key === " " || event.key === "ArrowUp";
      if (!up && event.key !== "ArrowDown") return;
      // Space on a focused link or button belongs to that button.
      if (event.key === " " && (event.target as Element).closest("a, button")) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (up || run.state === "running") event.preventDefault();
      if (event.repeat) return;
      if (up) press();
      else dive(run);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === " " || event.key === "ArrowUp") letGo(run);
    };
    const onRelease = () => letGo(run);

    const box = panel.current!;
    const resized = new ResizeObserver(setUp);
    resized.observe(canvas);
    box.addEventListener("pointerdown", press);
    window.addEventListener("pointerup", onRelease);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("themechange", setUp);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      box.removeEventListener("pointerdown", press);
      window.removeEventListener("pointerup", onRelease);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("themechange", setUp);
    };
  }, []);

  return (
    <div
      ref={panel}
      data-testid="page-run"
      data-state={view.state}
      className="relative h-64 touch-manipulation overflow-hidden rounded-lg bg-mint text-ink transition-colors duration-700 select-none sm:h-96"
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="A game: a sheet of paper runs across a desk and jumps over pencils, erasers and books."
        className="block size-full"
      />
      <p className="absolute top-4 right-5 text-title-lg tabular-nums sm:top-5 sm:right-6">
        <span ref={points}>0</span> / {GOAL}
      </p>
      <div
        aria-live="polite"
        className="pointer-events-none absolute top-4 left-5 max-w-[62%] sm:top-5 sm:left-6"
      >
        {view.state === "ready" && (
          <>
            <p className="text-title-lg">Help it run home</p>
            <p className="mt-1">Tap, space or ↑ to jump. Twice to go higher.</p>
          </>
        )}
        {view.state === "running" && view.home && (
          <p className="enter text-title-lg">Page 404 is home. How far can it go?</p>
        )}
        {view.state === "over" && (
          <div className="enter">
            <p className="text-title-lg">
              {view.home ? `It got home, and on to ${view.score}` : `Crumpled at ${view.score}`}
            </p>
            <p className="mt-1">Your best is {view.best}</p>
          </div>
        )}
      </div>
      {view.state !== "running" && (
        <Button
          size="lg"
          className="absolute top-[56%] left-1/2 -translate-x-1/2 -translate-y-1/2 sm:top-1/2"
          onClick={() => begin.current()}
        >
          {view.state === "ready" ? "Play" : "Run again"}
        </Button>
      )}
    </div>
  );
}
