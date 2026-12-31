import type { Memory } from "./types";

/** How many lines of each kind there can be, and how long one may be. The same numbers as in
 *  backend/app/memory/service.py. */
export const MEMORY_LIMITS: Record<Memory["kind"], { lines: number; length: number }> = {
  about: { lines: 100, length: 300 },
  work: { lines: 30, length: 140 },
};
