import { CatmullRomCurve3, Euler, MathUtils, Matrix4, Quaternion, Vector3 } from "three";

/**
 * The shapes the sheets take while the landing page scrolls. Each formation answers two
 * questions for a sheet: where it is, and how its paper is bent. Moving between formations is a
 * blend of the two answers.
 */
export const SHEETS = 15;
export const WIDTH = 2;
export const HEIGHT = 2.83;
export const COLUMNS = 14;
export const ROWS = 18;
const POINTS = (COLUMNS + 1) * (ROWS + 1);

export type Pose = { position: Vector3; rotation: Quaternion; scale: number };
export type SheetState = {
  index: number;
  /** 0 to 1: how far this sheet has moved out to the reader as the page with the answer. */
  lift: number;
  /** 0 to 1: how far this sheet has turned from the right side of the book to the left. */
  flip: number;
  /** Scroll position in chapters, so 1.5 is halfway between chapter 1 and chapter 2. */
  scroll: number;
};
type Formation = {
  place: (sheet: SheetState, out: Pose) => void;
  /** Writes x, y, z for every point of the sheet, row by row from the top. */
  bend: (sheet: SheetState, out: Float32Array) => void;
};

export const newPose = (): Pose => ({
  position: new Vector3(),
  rotation: new Quaternion(),
  scale: 1,
});

/** A stable "random" number, so the sheets move the same way on every visit. */
const noise = (seed: number) => {
  const value = Math.sin(seed * 127.1) * 43758.5453;
  return value - Math.floor(value);
};

/** Calls back with u from 0 (left) to 1 (right) and v from 1 (top) to -1 (bottom). */
function eachPoint(
  out: Float32Array,
  point: (u: number, v: number, write: (x: number, y: number, z: number) => void) => void,
) {
  for (let i = 0; i < POINTS; i++) {
    const u = (i % (COLUMNS + 1)) / COLUMNS;
    const v = 1 - (2 * Math.floor(i / (COLUMNS + 1))) / ROWS;
    point(u, v, (x, y, z) => out.set([x, y, z], i * 3));
  }
}

const quaternion = (x: number, y: number, z: number) =>
  new Quaternion().setFromEuler(new Euler(x, y, z));
const spare = { euler: new Euler(), turn: new Quaternion(), point: new Vector3() };

/* 1. A pile of paper with one page lifted toward the reader. */
export const PILE_ROTATION = quaternion(-0.98, 0, 0.52);
export const PILE_POSITION = new Vector3(0.1, -0.62, -0.4);
const LIFTED = { x: -0.42, y: -1.3, z: 2.08, turn: quaternion(0.86, 0.02, -0.36) };

const pile: Formation = {
  place({ index, lift }, out) {
    const { lerp } = MathUtils;
    // Slide out sideways first, then rise, so the page does not cut through the pile.
    const slide = Math.sin(Math.PI * lift) * 1.15;
    out.position
      .set(
        lerp((noise(index + 1) - 0.5) * 0.34, LIFTED.x, lift) + slide,
        lerp((noise(index + 31) - 0.5) * 0.3, LIFTED.y, lift),
        lerp(index * 0.035, LIFTED.z, lift * lift),
      )
      .applyQuaternion(PILE_ROTATION)
      .add(PILE_POSITION);
    out.rotation
      .setFromEuler(spare.euler.set(0, 0, (noise(index + 61) - 0.5) * 0.34))
      .slerp(LIFTED.turn, lift * lift)
      .premultiply(PILE_ROTATION);
    out.scale = 1;
  },
  bend(_, out) {
    eachPoint(out, (u, v, write) => {
      const x = u * 2 - 1;
      const curl = 0.09 * Math.max(0, x * -v) ** 3 + 0.03 * Math.max(0, x * v) ** 3;
      write((x * WIDTH) / 2, (v * HEIGHT) / 2, curl);
    });
  },
};

/* 2. An open book. Sheets turn over from the right side to the left. */
const BOOK_ROTATION = quaternion(-0.62, 0.1, 0.09);
const BOOK_SCALE = 0.8;

const book: Formation = {
  place({ index, flip }, out) {
    // The first pages lie on top on the right. Once turned, the last ones lie on top.
    const depth = MathUtils.lerp(index, SHEETS - 1 - index, flip) * 0.022;
    out.position.set(0, 0, depth).applyQuaternion(BOOK_ROTATION);
    out.position.y -= 0.3;
    out.rotation.copy(BOOK_ROTATION);
    out.scale = BOOK_SCALE;
  },
  bend({ flip }, out) {
    // Walk from the spine to the edge. The edge trails behind while the page turns.
    const angle = flip * Math.PI;
    const step = WIDTH / COLUMNS;
    const xs = [0];
    const zs = [0];
    for (let i = 0; i < COLUMNS; i++) {
      const s = (i + 0.5) / COLUMNS;
      const slope = angle + Math.cos(angle) * 0.75 * (1 - s) ** 3 - Math.sin(angle) * 1.15 * s;
      xs.push(xs[i] + Math.cos(slope) * step);
      zs.push(zs[i] + Math.sin(slope) * step);
    }
    eachPoint(out, (u, v, write) => {
      const column = Math.round(u * COLUMNS);
      write(xs[column], (v * HEIGHT) / 2, zs[column]);
    });
  },
};

/* 3. Paper planes on one long curve. Scrolling flies them along it. */
const FLIGHT = new CatmullRomCurve3(
  [
    [-3.6, 2.9, -4],
    [-1.3, 1.9, -1.6],
    [0.9, 1.5, -0.5],
    [1.25, 0.4, 0.3],
    [-0.2, -0.15, 0.7],
    [-1.35, -0.75, 0.6],
    [-0.5, -1.75, 0.8],
    [1.4, -1.9, 1],
    [4.4, -1.2, 1.2],
  ].map(([x, y, z]) => new Vector3(x, y, z)),
);
const frame = { x: new Vector3(), y: new Vector3(), z: new Vector3(), matrix: new Matrix4() };
const FOLD = 2 / 7; // on a column line, so the crease is sharp

const planes: Formation = {
  place({ index, scroll }, out) {
    const along = MathUtils.clamp(0.1 + (index / (SHEETS - 1)) * 0.78 + (scroll - 2) * 0.28, 0, 1);
    FLIGHT.getPoint(along, out.position);
    out.position.x += (noise(index + 5) - 0.5) * 0.7;
    out.position.y += (noise(index + 15) - 0.5) * 0.7;
    // The nose follows the curve and the wings stay turned toward the reader.
    FLIGHT.getTangent(along, frame.y);
    frame.z.set((noise(index + 25) - 0.5) * 0.7, 0.75, 0.8);
    frame.z.addScaledVector(frame.y, -frame.z.dot(frame.y)).normalize();
    frame.x.crossVectors(frame.y, frame.z);
    out.rotation.setFromRotationMatrix(frame.matrix.makeBasis(frame.x, frame.y, frame.z));
    out.scale = 0.3 + 0.07 * noise(index + 35);
  },
  bend(_, out) {
    eachPoint(out, (u, v, write) => {
      const side = Math.sign(u - 0.5);
      const across = Math.abs(u * 2 - 1);
      const tail = (1 - v) / 2; // 0 at the nose
      if (across <= FOLD) {
        const part = across / FOLD;
        write(side * 0.05 * part, (v * HEIGHT) / 2, -(1 - part) * (0.08 + 0.52 * tail));
      } else {
        const part = (across - FOLD) / (1 - FOLD);
        const span = 0.05 + part * 1.05 * tail ** 0.85;
        write(side * span, (v * HEIGHT) / 2, part * tail * 0.22);
      }
    });
  },
};

/** A sheet bent around an upright cylinder. */
const curved =
  (arc: number): Formation["bend"] =>
  (_, out) => {
    const radius = WIDTH / arc;
    eachPoint(out, (u, v, write) => {
      const angle = (u - 0.5) * arc;
      write(Math.sin(angle) * radius, (v * HEIGHT) / 2, (Math.cos(angle) - 1) * radius);
    });
  };

/* 4. A spiral staircase of passages. */
const SPIRAL_ROTATION = quaternion(0.22, 0, -0.2);

const spiral: Formation = {
  place({ index, scroll }, out) {
    const angle = index * 0.62 + (scroll - 3) * 2.4;
    out.position
      .set(Math.sin(angle) * 1.2, (index - (SHEETS - 1) / 2) * 0.24, Math.cos(angle) * 1.2)
      .applyQuaternion(SPIRAL_ROTATION);
    out.rotation.setFromEuler(spare.euler.set(0, angle, 0)).premultiply(SPIRAL_ROTATION);
    out.scale = 0.46;
  },
  bend: curved(1.1),
};

/* 5. A ring of pages, with the one that has the answer in front. */
const RING_ROTATION = quaternion(0.42, 0, -0.2);
const FRONT = { position: new Vector3(0, -0.2, 1), turn: quaternion(-0.06, -0.16, 0.05) };

const ring: Formation = {
  place({ index, lift, scroll }, out) {
    const angle = (index / SHEETS) * Math.PI * 2 + (scroll - 4) * 1.8;
    out.position
      .set(Math.sin(angle) * 1.95, 0, Math.cos(angle) * 1.95)
      .applyQuaternion(RING_ROTATION)
      .add(spare.point.set(0, 0.1, -1.1))
      .lerp(FRONT.position, lift);
    out.rotation
      .copy(RING_ROTATION)
      .multiply(spare.turn.setFromEuler(spare.euler.set(0, angle, 0)))
      .slerp(FRONT.turn, lift);
    out.scale = MathUtils.lerp(0.34, 1, lift);
  },
  bend: curved(0.35),
};

export const FORMATIONS: Formation[] = [pile, book, planes, spiral, ring];
/** The only one whose sheets change their bend while they stay in it. */
export const BOOK = FORMATIONS.indexOf(book);

/** Which two formations a sheet is between, and how far. Upper sheets leave first. */
export function blendAt(scroll: number, index: number) {
  const from = MathUtils.clamp(Math.floor(scroll), 0, FORMATIONS.length - 2);
  // Hold each shape for a while around its chapter, and change in between.
  const moving = MathUtils.clamp((scroll - from - 0.22) / 0.56, 0, 1);
  const delay = 1 - index / (SHEETS - 1);
  const t = MathUtils.clamp(moving * 1.6 - delay * 0.6, 0, 1);
  return { from, to: from + 1, t: MathUtils.smootherstep(t, 0, 1) };
}

export const pointCount = POINTS;
