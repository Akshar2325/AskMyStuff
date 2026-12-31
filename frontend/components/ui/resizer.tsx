"use client";

import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const rem = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize);

/** The width of a panel in rem, kept in this browser. */
export function usePanelWidth(key: string, standard: number, min: number, max: number) {
  const limit = useCallback((width: number) => Math.min(max, Math.max(min, width)), [max, min]);
  const [width, setWidth] = useState(() => {
    try {
      const kept = Number(window.localStorage.getItem(key));
      return Number.isFinite(kept) && kept > 0 ? limit(kept) : standard;
    } catch {
      return standard;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(key, String(width));
    } catch {
      // Resizing still works when browser storage is disabled.
    }
  }, [key, width]);
  return [width, useCallback((next: number) => setWidth(limit(next)), [limit])] as const;
}

/** The edge of a panel. Drag it, or press the arrow keys. It stands inside the panel it resizes. */
export function Resizer({
  label,
  panel,
  side,
  width,
  min,
  max,
  spare = 0,
  onWidth,
  className,
}: {
  label: string;
  /** The id of the panel. */
  panel: string;
  /** Where the edge is: on the right of a panel that stands left, and the other way round. */
  side: "left" | "right";
  width: number;
  min: number;
  max: number;
  /** What must be left for the rest of the row, in rem. */
  spare?: number;
  onWidth: (width: number) => void;
  className?: string;
}) {
  const resize = (edge: HTMLElement, wanted: (box: DOMRect) => number) => {
    const box = edge.parentElement!.getBoundingClientRect();
    const row = edge.parentElement!.parentElement!.clientWidth;
    onWidth(Math.min(wanted(box) / rem(), spare ? row / rem() - spare : max));
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-controls={panel}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(width * 10) / 10}
      className={cn(
        "absolute inset-y-0 z-10 w-2 cursor-col-resize touch-none select-none hover:bg-ink/15 focus-visible:bg-ink/15",
        side === "right" ? "-right-1" : "-left-1",
        className,
      )}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        resize(event.currentTarget, (box) =>
          side === "right" ? event.clientX - box.left : box.right - event.clientX,
        );
      }}
      onKeyDown={(event) => {
        const way = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        if (!way) return;
        event.preventDefault();
        const step = way * (side === "right" ? 1 : -1) * rem();
        resize(event.currentTarget, (box) => box.width + step);
      }}
    />
  );
}
