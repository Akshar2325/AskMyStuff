import { CanvasTexture, SRGBColorSpace } from "three";
import { gapAfter, hasSpaces, pieces } from "./line-breaks";
import type { PilePage } from "./pile-content";

const WIDTH = 1024;
const HEIGHT = 1448; // A4
const MARGIN = 96;
const INK = "#181d26";
const QUIET = "#5c616b";

export type Stroke = { x: number; y: number; width: number; height: number };
export type PaperTexture = { texture: CanvasTexture; strokes: Stroke[] };

/**
 * Draw a page of real text. Returns where the answer line landed, as fractions of the page, so
 * the highlighter can be animated over it.
 */
export function drawPage(
  page: PilePage,
  serif: string,
  language: string,
  resolution = 1,
): PaperTexture {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * resolution;
  canvas.height = HEIGHT * resolution;
  const context = canvas.getContext("2d")!;
  context.scale(resolution, resolution);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.textBaseline = "alphabetic";

  const strokes: Stroke[] = [];
  const spaced = hasSpaces(language);
  let y = 160;

  function write(
    runs: { text: string; mark?: boolean }[],
    { size = 40, weight = 400, color = INK, leading = 1.42, after = 26 } = {},
  ) {
    if (y > HEIGHT - 200) return; // no room left for a whole paragraph
    context.font = `${weight} ${size}px ${serif}`;
    context.fillStyle = color;
    const space = spaced ? context.measureText(" ").width : 0;
    let x = MARGIN;
    for (const { text, mark } of runs) {
      for (const word of pieces(text, language)) {
        const width = context.measureText(word).width;
        if (x + width > WIDTH - MARGIN) {
          x = MARGIN;
          y += size * leading;
        }
        context.fillText(word, x, y);
        if (mark) {
          const current = strokes.at(-1);
          const top = y - size * 0.86;
          if (current && current.y === top) current.width = x + width - current.x;
          else strokes.push({ x, y: top, width, height: size * 1.14 });
        }
        x += width + space;
      }
    }
    y += size * leading + after;
  }

  write([{ text: page.title }], { size: 70, weight: 500, leading: 1.15, after: 34 });
  for (const text of page.before) write([{ text }], { color: QUIET });
  y += 22;
  write([{ text: page.heading }], { size: 54, weight: 500, leading: 1.2, after: 12 });
  write([{ text: page.lead }, { text: page.line, mark: true }, { text: page.rest }]);
  for (const text of page.after) write([{ text }], { color: QUIET });
  write([{ text: page.before.reduce((all, text) => all + gapAfter(all) + text, "") }], {
    color: QUIET,
  });

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return {
    texture,
    strokes: strokes.map((stroke) => ({
      x: (stroke.x - 8) / WIDTH,
      y: stroke.y / HEIGHT,
      width: (stroke.width + 16) / WIDTH,
      height: stroke.height / HEIGHT,
    })),
  };
}
