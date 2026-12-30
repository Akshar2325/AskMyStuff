/** The rules of the game on the 404 page, without any drawing. Lengths are pixels, times seconds. */

/** The number to reach, of course. */
export const GOAL = 404;
export const PAGE = { x: 72, width: 34, height: 44 };

const GRAVITY = 2700;
const JUMP = 880;
const SECOND_JUMP = 760;
/** Letting go early makes a small hop. */
const HOP = 380;
const SLOWEST = 300;
const FASTEST = 620;
const PIXELS_PER_POINT = 45;
const LINE_POINTS = 10;

const OBSTACLES = {
  eraser: { width: 38, height: 26 },
  pencil: { width: 18, height: 60 },
  books: { width: 58, height: 46 },
};
export type Kind = keyof typeof OBSTACLES | "line";
/** Something on the way. `bottom` is its height above the ground. */
export type Thing = { kind: Kind; x: number; bottom: number; width: number; height: number };
export type Happening = "land" | "line" | "hit" | "home";

export type Run = {
  state: "ready" | "running" | "over";
  distance: number;
  lines: number;
  speed: number;
  /** The page's height above the ground, and how fast it rises. */
  height: number;
  rise: number;
  jumps: number;
  things: Thing[];
  untilNext: number;
};

export const newRun = (state: Run["state"] = "ready"): Run => ({
  state,
  distance: 0,
  lines: 0,
  speed: SLOWEST,
  height: 0,
  rise: 0,
  jumps: 0,
  things: [],
  untilNext: 500,
});

export const score = (run: Run) =>
  Math.floor(run.distance / PIXELS_PER_POINT) + run.lines * LINE_POINTS;

/** Once from the ground and once more in the air. */
export function jump(run: Run) {
  if (run.jumps >= 2) return;
  run.rise = run.jumps ? SECOND_JUMP : JUMP;
  run.jumps++;
}

export function letGo(run: Run) {
  run.rise = Math.min(run.rise, HOP);
}

export function dive(run: Run) {
  if (run.height > 0) run.rise = -JUMP;
}

function addNext(run: Run, edge: number, random: () => number) {
  const points = score(run);
  const kinds = ["eraser", "pencil", "books"] as const;
  const known = points < 40 ? 1 : points < 90 ? 2 : 3;
  const kind = kinds[Math.floor(random() * known)];
  run.things.push({ kind, x: edge, bottom: 0, ...OBSTACLES[kind] });
  // Always room to land and to jump again.
  const gap = run.speed * (1.05 + random() * 0.9);
  run.untilNext = OBSTACLES[kind].width + gap;
  if (random() < 0.5) {
    const bottom = 60 + random() * 60;
    run.things.push({ kind: "line", x: edge + gap / 2, bottom, width: 54, height: 12 });
  }
}

/** The page's own box is a little smaller than it looks, so a near miss is a miss. */
const touches = (run: Run, thing: Thing) =>
  thing.x < PAGE.x + PAGE.width - 7 &&
  thing.x + thing.width > PAGE.x + 7 &&
  run.height < thing.bottom + thing.height - 5 &&
  run.height + PAGE.height > thing.bottom;

/** Moves everything on by `time`, and tells what happened. `edge` is where new things come in. */
export function step(run: Run, time: number, edge: number, random = Math.random): Happening[] {
  if (run.state !== "running") return [];
  const happened: Happening[] = [];
  const before = score(run);

  run.speed = Math.min(FASTEST, run.speed + 7 * time);
  const moved = run.speed * time;
  run.distance += moved;
  run.untilNext -= moved;
  for (const thing of run.things) thing.x -= moved;
  if (run.untilNext <= 0) addNext(run, edge, random);

  const flying = run.height > 0 || run.rise > 0;
  run.height += run.rise * time - (GRAVITY * time * time) / 2;
  run.rise -= GRAVITY * time;
  if (run.height <= 0) {
    run.height = run.rise = run.jumps = 0;
    if (flying) happened.push("land");
  }

  run.things = run.things.filter((thing) => {
    if (!touches(run, thing)) return thing.x + thing.width > -20;
    if (thing.kind === "line") {
      run.lines++;
      happened.push("line");
      return false;
    }
    run.state = "over";
    happened.push("hit");
    return true;
  });
  if (before < GOAL && score(run) >= GOAL) happened.push("home");
  return happened;
}
