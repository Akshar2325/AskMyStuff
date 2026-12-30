"use client";

import { useEffect, useRef } from "react";
import { NAME } from "@/lib/content";
import { LETTERS } from "./letters";

/** How long ink stays wet, in milliseconds. It gets thinner until it is gone. */
const DRIES_IN = 1500;
const SWEEP = 1700;
const TRACKING = -0.035;
/** Of the font size: how tall the letters are, and how wide the marker is. */
const TALL = 0.74;
const MARKER = 0.46;
/** How much of the letters shows. The end of the page cuts off the rest. */
const SHOWN = 0.6;

/** "lifted" means the marker was put down here, so no line leads to this point. */
type Point = { x: number; y: number; at: number; lifted?: boolean };

/**
 * The name across the whole page, sunk into its bottom edge, in outlined letters on ruled paper. The
 * cursor inks the letters it passes, each with its own pen. They climb out to meet it, and the ink
 * dries behind it. When the name scrolls into view, one stroke is drawn by itself, which also shows
 * it on touch screens.
 */
export function InkWordmark() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const screen = canvas.getContext("2d")!;
    const letters = document.createElement("canvas").getContext("2d")!;
    const ink = document.createElement("canvas").getContext("2d")!;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let size = 0;
    let scale = 1;
    let places: { letter: string; pen: string; x: number; middle: number; rise: number }[] = [];
    let colors = { sheet: "", outline: "", rule: "" };
    let trail: Point[] = [];
    let sweepFrom: number | null = null;
    let entered = true;
    let frame = 0;

    const setUp = () => {
      const style = getComputedStyle(canvas);
      const color = (name: string) => style.getPropertyValue(`--color-${name}`).trim();
      colors = {
        sheet: color("canvas"),
        outline: color("border-strong"),
        rule: color("hairline"),
      };
      scale = Math.min(window.devicePixelRatio, 2);
      const width = canvas.clientWidth * scale;
      const height = canvas.clientHeight * scale;
      const font = (px: number) => `500 ${px}px ${style.fontFamily}`;
      // Measured at 1000px: where each letter stands, with kerning.
      screen.font = font(1000);
      const ends = [...NAME].map((_, i) => screen.measureText(NAME.slice(0, i + 1)).width / 1000);
      const total = ends.at(-1)! + TRACKING * (NAME.length - 1);
      size = (width - 4 * scale) / total;
      const left = (width - total * size) / 2;
      places = LETTERS.map(({ letter, pen }, i) => {
        const own = screen.measureText(letter).width / 1000;
        const x = left + (ends[i] - own + TRACKING * i) * size;
        return {
          letter,
          pen: style.getPropertyValue(pen),
          x,
          middle: x + (own * size) / 2,
          rise: 0,
        };
      });
      for (const layer of [screen, letters, ink]) {
        layer.canvas.width = width;
        layer.canvas.height = height;
        layer.font = font(size);
        layer.lineCap = "round";
      }
      draw(performance.now());
    };

    const write = (
      layer: CanvasRenderingContext2D,
      how: "fillText" | "strokeText",
      inPens = false,
    ) => {
      const baseline = layer.canvas.height + (1 - SHOWN) * TALL * size;
      for (const { letter, pen, x, rise } of places) {
        if (inPens) layer.fillStyle = pen;
        layer[how](letter, x, baseline - rise);
      }
    };

    const draw = (now: number) => {
      const { width, height } = screen.canvas;
      screen.clearRect(0, 0, width, height);
      // The outline first and the sheet on top, which hides lines inside the letters.
      screen.strokeStyle = colors.outline;
      screen.lineWidth = 2.5 * scale;
      write(screen, "strokeText");
      screen.fillStyle = colors.sheet;
      write(screen, "fillText");

      letters.clearRect(0, 0, width, height);
      write(letters, "fillText", true);
      // Ruled lines inside the letters.
      ink.globalCompositeOperation = "source-over";
      ink.clearRect(0, 0, width, height);
      ink.fillStyle = colors.rule;
      for (let y = 0; y < height; y += size * 0.055) ink.fillRect(0, y, width, scale);
      ink.globalCompositeOperation = "destination-in";
      ink.drawImage(letters.canvas, 0, 0);
      screen.drawImage(ink.canvas, 0, 0);
      // The strokes, which then take the colours of the letters they cross.
      ink.globalCompositeOperation = "source-over";
      ink.clearRect(0, 0, width, height);
      if (calm) ink.fillRect(0, 0, width, height);
      for (let i = 1; i < trail.length; i++) {
        const [from, to] = [trail[i - 1], trail[i]];
        const wet = 1 - (now - to.at) / DRIES_IN;
        if (wet <= 0 || to.lifted) continue;
        ink.lineWidth = MARKER * size * Math.sqrt(wet);
        ink.beginPath();
        ink.moveTo(from.x, from.y);
        ink.lineTo(to.x, to.y);
        ink.stroke();
      }
      ink.globalCompositeOperation = "source-in";
      ink.drawImage(letters.canvas, 0, 0);
      screen.drawImage(ink.canvas, 0, 0);
    };

    const tick = (now: number) => {
      if (sweepFrom !== null) {
        const part = Math.min(1, (now - sweepFrom) / SWEEP);
        const { width, height } = screen.canvas;
        const y = height * (0.6 + 0.16 * Math.sin(part * Math.PI * 5));
        trail.push({ x: part * width * 1.04 - width * 0.02, y, at: now });
        if (part === 1) sweepFrom = null;
      }
      trail = trail.filter((point) => now - point.at < DRIES_IN);
      const tip = trail.at(-1);
      let moving = false;
      for (const place of places) {
        const wet = tip ? 1 - (now - tip.at) / 500 : 0;
        const near = tip ? 1 - Math.abs(tip.x - place.middle) / (size * 0.75) : 0;
        const goal = Math.max(0, wet) * Math.max(0, near) * size * 0.15;
        place.rise += (goal - place.rise) * 0.16;
        if (place.rise > 0.2) moving = true;
      }
      draw(now);
      frame = trail.length || moving || sweepFrom !== null ? requestAnimationFrame(tick) : 0;
    };
    const start = () => {
      if (!frame && !calm) frame = requestAnimationFrame(tick);
    };

    const onMove = (event: PointerEvent) => {
      if (calm) return;
      sweepFrom = null;
      const box = canvas.getBoundingClientRect();
      const at = performance.now();
      const x = (event.clientX - box.left) * scale;
      const y = (event.clientY - box.top) * scale;
      trail.push({ x, y, at, lifted: entered });
      entered = false;
      start();
    };

    const onLeave = () => {
      entered = true;
    };

    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        seen.disconnect();
        sweepFrom = performance.now();
        start();
      },
      { threshold: 0.6 },
    );
    const resized = new ResizeObserver(setUp);
    // The canvas cannot wait for a web font by itself. The footer text above loads the same one.
    let gone = false;
    document.fonts.ready.then(() => {
      if (gone) return;
      resized.observe(canvas);
      seen.observe(canvas);
    });
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    window.addEventListener("themechange", setUp);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      resized.disconnect();
      seen.disconnect();
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("themechange", setUp);
    };
  }, []);

  return (
    <canvas
      ref={ref}
      aria-hidden
      data-testid="wordmark"
      className="block aspect-[7.8/1] w-full touch-pan-y font-sans"
    />
  );
}
