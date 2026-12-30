import { type Happening, PAGE, type Run, type Thing } from "./run";

export type Colors = {
  ink: string;
  paper: string;
  outline: string;
  pens: { yellow: string; coral: string; mint: string; peach: string; blue: string };
};
/** A scrap of paper in the air. */
export type Scrap = {
  x: number;
  y: number;
  dx: number;
  dy: number;
  size: number;
  color: string;
  left: number;
};

type Pen = CanvasRenderingContext2D;

export const GROUND = 44;

function shape(pen: Pen, points: number[][], fill: string, stroke?: string) {
  pen.beginPath();
  points.forEach(([x, y]) => pen.lineTo(x, y));
  pen.closePath();
  pen.fillStyle = fill;
  pen.fill();
  if (stroke) {
    pen.strokeStyle = stroke;
    pen.stroke();
  }
}

function block(pen: Pen, x: number, y: number, w: number, h: number, r: number, fill: string) {
  pen.beginPath();
  pen.roundRect(x, y, w, h, r);
  pen.fillStyle = fill;
  pen.fill();
  pen.stroke();
}

function line(pen: Pen, x1: number, y1: number, x2: number, y2: number) {
  pen.beginPath();
  pen.moveTo(x1, y1);
  pen.lineTo(x2, y2);
  pen.stroke();
}

/** Every thing is drawn with its feet at 0, so y is negative. */
function drawThing(pen: Pen, { kind, width: w, height: h }: Thing, { pens, paper }: Colors) {
  if (kind === "eraser") {
    block(pen, 0, -h, w, h, 5, pens.peach);
    block(pen, 11, -h, w - 11, h, 3, pens.blue);
  } else if (kind === "pencil") {
    shape(
      pen,
      [
        [0, -h + 18],
        [w / 2, -h],
        [w, -h + 18],
      ],
      paper,
      pen.strokeStyle as string,
    );
    shape(
      pen,
      [
        [w / 2 - 3, -h + 6],
        [w / 2, -h],
        [w / 2 + 3, -h + 6],
      ],
      pen.strokeStyle as string,
    );
    block(pen, 0, -h + 18, w, h - 18, 1, pens.yellow);
    line(pen, w / 2, -h + 19, w / 2, -10);
    block(pen, 0, -10, w, 10, 2, pens.coral);
  } else if (kind === "books") {
    const third = h / 3;
    block(pen, 0, -third, w, third, 3, pens.coral);
    block(pen, 6, -2 * third, w - 10, third, 3, pens.mint);
    block(pen, 2, -h, w - 14, third, 3, pens.blue);
    line(pen, 9, -third, 9, 0);
    line(pen, 14, -2 * third, 14, -third);
    line(pen, 10, -h, 10, -2 * third);
  } else {
    // A highlighted line of text to pick up.
    pen.fillStyle = pens.yellow;
    pen.beginPath();
    pen.roundRect(0, -h - 3, w, h + 6, 3);
    pen.fill();
    line(pen, 6, -h / 2, w * 0.45, -h / 2);
    line(pen, w * 0.45 + 6, -h / 2, w - 6, -h / 2);
  }
}

/** The page: paper with a folded corner, eyes, a highlighted line and two running legs. */
function drawPage(pen: Pen, run: Run, squash: number, { ink, pens, paper, outline }: Colors) {
  const { width: w, height: h } = PAGE;
  pen.save();
  if (run.state === "over") {
    // Crumpled into a ball.
    const ball = [
      [-17, -8],
      [-13, -25],
      [-3, -33],
      [10, -31],
      [18, -20],
      [17, -6],
      [7, 0],
      [-9, 0],
    ];
    shape(pen, ball, paper, outline);
    line(pen, -13, -25, -2, -17);
    line(pen, -2, -17, 10, -31);
    line(pen, -2, -17, 7, 0);
    line(pen, -2, -17, 17, -9);
    pen.restore();
    return;
  }
  pen.rotate(Math.max(-0.22, Math.min(0.22, -run.rise / 3600)));
  pen.scale(1 + squash * 0.22, 1 - squash * 0.22);

  // The legs stand before the panel, so they take the colour of its text.
  pen.strokeStyle = ink;
  const leg = 9;
  const swing = run.height > 0 ? 0.9 : Math.sin(run.distance / 13);
  for (const side of [-1, 1]) {
    const foot = side * swing * 9;
    line(pen, side * 6, -leg, side * 6 + foot, run.height > 0 ? -3 : -Math.max(0, foot) * 0.4);
    line(
      pen,
      side * 6 + foot,
      run.height > 0 ? -3 : -Math.max(0, foot) * 0.4,
      side * 6 + foot + 5,
      run.height > 0 ? -3 : -Math.max(0, foot) * 0.4,
    );
  }
  const top = -h - 2;
  const fold = 11;
  shape(
    pen,
    [
      [-w / 2, top],
      [w / 2 - fold, top],
      [w / 2, top + fold],
      [w / 2, -leg],
      [-w / 2, -leg],
    ],
    paper,
    outline,
  );
  shape(
    pen,
    [
      [w / 2 - fold, top],
      [w / 2 - fold, top + fold],
      [w / 2, top + fold],
    ],
    pens.mint,
    outline,
  );
  pen.fillStyle = pens.yellow;
  pen.fillRect(-w / 2 + 5, -20, w - 10, 6);
  pen.fillStyle = outline;
  for (const x of [-3, 8]) {
    pen.beginPath();
    pen.ellipse(x, top + 17, 2, run.height > 60 ? 3.4 : 2.6, 0, 0, Math.PI * 2);
    pen.fill();
  }
  pen.restore();
}

export function draw(
  pen: Pen,
  run: Run,
  scraps: Scrap[],
  squash: number,
  colors: Colors,
  width: number,
  height: number,
) {
  const ground = height - GROUND;
  pen.clearRect(0, 0, width, height);
  pen.lineJoin = pen.lineCap = "round";

  // Shelves of files far behind, which pass slower than the ground.
  pen.fillStyle = colors.ink;
  pen.globalAlpha = 0.07;
  const far = run.distance * 0.25;
  for (let i = Math.floor(far / 46); i * 46 - far < width; i++) {
    const tall = 40 + ((((i * 73) % 97) + 97) % 97);
    if (i % 7) pen.fillRect(i * 46 - far, ground - tall, 38, tall);
  }
  pen.globalAlpha = 1;

  pen.strokeStyle = colors.ink;
  pen.lineWidth = 2;
  line(pen, 0, ground, width, ground);
  pen.lineWidth = 1.5;
  for (let i = Math.floor(run.distance / 88); i * 88 - run.distance < width; i++) {
    const x = i * 88 - run.distance;
    line(pen, x, ground + 12, x + 18 + ((i * 31) % 26), ground + 12);
    line(pen, x + 40, ground + 26, x + 52 + ((i * 17) % 20), ground + 26);
  }

  pen.strokeStyle = colors.outline;
  pen.lineWidth = 2;
  for (const thing of run.things) {
    pen.save();
    pen.translate(thing.x, ground - thing.bottom);
    drawThing(pen, thing, colors);
    pen.restore();
  }
  pen.save();
  pen.translate(PAGE.x + PAGE.width / 2, ground - run.height);
  drawPage(pen, run, squash, colors);
  pen.restore();

  for (const { x, y, size, color, left } of scraps) {
    pen.save();
    pen.translate(x, ground - y);
    pen.rotate(left * 7);
    pen.globalAlpha = Math.min(1, left * 2);
    pen.fillStyle = color;
    pen.fillRect(-size / 2, -size / 2, size, size * 0.7);
    pen.restore();
  }
}

const HOW_MANY: Record<Happening, number> = { land: 4, line: 9, hit: 16, home: 90 };

/** The scraps that fly when something happens. */
export function tear(what: Happening, run: Run, { pens, paper }: Colors): Scrap[] {
  const all = Object.values(pens);
  const force = { land: 60, line: 170, hit: 260, home: 620 }[what];
  return Array.from({ length: HOW_MANY[what] }, (_, i) => ({
    x: PAGE.x + PAGE.width / 2,
    y: run.height + (what === "land" ? 2 : 24),
    dx: (Math.random() - (what === "home" ? 0.2 : 0.5)) * 2 * force,
    dy: Math.random() * force,
    size: 4 + Math.random() * 5,
    color: what === "line" ? pens.yellow : what === "home" ? all[i % all.length] : paper,
    left: 0.4 + Math.random() * (what === "home" ? 1.6 : 0.5),
  }));
}
