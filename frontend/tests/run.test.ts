import { describe, expect, it } from "vitest";
import { GOAL, jump, newRun, PAGE, type Run, score, step } from "@/components/not-found/run";

/** Random numbers that are the same every time. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

function play(seed: number, seconds: number, edge: number, decide: (run: Run) => void) {
  const run = newRun("running");
  const random = seeded(seed);
  for (let frame = 0; frame < seconds * 60 && run.state === "running"; frame++) {
    decide(run);
    step(run, 1 / 60, edge, random);
  }
  return run;
}

/** Jumps once, just before each obstacle. */
function careful(run: Run) {
  const next = run.things.find((thing) => thing.kind !== "line" && thing.x > PAGE.x + PAGE.width);
  if (next && !run.jumps && next.x - PAGE.x - PAGE.width < run.speed * 0.12) jump(run);
}

describe("the game on the 404 page", () => {
  it("ends when the page runs into something", () => {
    const run = play(1, 30, 900, () => {});
    expect(run.state).toBe("over");
    expect(score(run)).toBeLessThan(40);
  });

  it("can always be won with single jumps, on wide and narrow screens", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const run = play(seed, 90, seed % 2 ? 960 : 520, careful);
      expect(run.state, `seed ${seed}`).toBe("running");
      expect(score(run)).toBeGreaterThan(GOAL);
    }
  });

  it("reaches 404 in about 40 seconds", () => {
    const points = score(play(3, 45, 1200, careful));
    expect(points).toBeGreaterThan(GOAL);
    expect(score(play(3, 25, 1200, careful))).toBeLessThan(GOAL);
  });

  it("allows two jumps before landing", () => {
    const run = newRun("running");
    jump(run);
    step(run, 0.1, 900);
    jump(run);
    const { rise } = run;
    jump(run);
    expect(run.rise).toBe(rise);
  });
});
