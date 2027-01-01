/** Draws Mermaid code as an SVG that follows the theme of the page. */

/** Mermaid needs real colors to work with. Afterwards each one becomes the variable it stands for, so
 *  a diagram turns dark with the page, and light again on paper, without being drawn again. */
const COLORS = {
  "#181d26": "ink",
  "#5c616b": "quiet",
  "#dddddd": "hairline",
  "#9297a0": "border-strong",
  "#ffffff": "canvas",
  "#f8fafc": "surface-soft",
  "#e0e2e6": "surface-strong",
  "#f5e9d4": "cream",
  "#fcab79": "peach",
  "#a8d8c4": "mint",
} as const;
type Color = (typeof COLORS)[keyof typeof COLORS];
const hex = (name: Color) => Object.entries(COLORS).find(([, each]) => each === name)![0];

const FILLS: Color[] = ["mint", "cream", "peach", "surface-strong", "surface-soft"];
/** The names that Mermaid gives to the colors of slices, branches and periods. */
const numbered = (name: string, from: number, count: number, color: (index: number) => string) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [name + (from + i), color(i)]));
const fill = (index: number) => hex(FILLS[index % FILLS.length]);

const themeVariables = {
  fontSize: "15px",
  background: hex("canvas"),
  mainBkg: hex("surface-soft"),
  primaryColor: hex("surface-soft"),
  primaryTextColor: hex("ink"),
  primaryBorderColor: hex("ink"),
  secondaryColor: hex("mint"),
  secondaryTextColor: hex("ink"),
  secondaryBorderColor: hex("ink"),
  tertiaryColor: hex("cream"),
  tertiaryTextColor: hex("ink"),
  tertiaryBorderColor: hex("ink"),
  lineColor: hex("quiet"),
  textColor: hex("ink"),
  titleColor: hex("ink"),
  nodeTextColor: hex("ink"),
  edgeLabelBackground: hex("canvas"),
  clusterBkg: hex("canvas"),
  clusterBorder: hex("border-strong"),
  noteBkgColor: hex("cream"),
  noteTextColor: hex("ink"),
  noteBorderColor: hex("border-strong"),
  actorBkg: hex("surface-soft"),
  actorBorder: hex("ink"),
  actorTextColor: hex("ink"),
  signalColor: hex("ink"),
  signalTextColor: hex("ink"),
  pieTitleTextColor: hex("ink"),
  pieSectionTextColor: hex("ink"),
  pieLegendTextColor: hex("ink"),
  pieStrokeColor: hex("canvas"),
  pieOuterStrokeColor: hex("canvas"),
  taskTextColor: hex("ink"),
  taskTextDarkColor: hex("ink"),
  taskTextOutsideColor: hex("ink"),
  taskBkgColor: hex("mint"),
  taskBorderColor: hex("ink"),
  gridColor: hex("hairline"),
  sectionBkgColor: hex("surface-soft"),
  altSectionBkgColor: hex("canvas"),
  ...numbered("pie", 1, 12, fill),
  ...numbered("cScale", 0, 12, fill),
  ...numbered("cScaleLabel", 0, 12, () => hex("ink")),
  ...numbered("cScaleInv", 0, 12, () => hex("ink")),
  ...numbered("fillType", 0, 8, fill),
  git0: hex("surface-strong"), // the middle of a mind map
  gitBranchLabel0: hex("ink"),
  rowOdd: hex("surface-soft"),
  rowEven: hex("canvas"),
  pieOpacity: "1",
};

const inTheme = (svg: string) =>
  Object.entries(COLORS).reduce(
    (text, [color, name]) =>
      text
        .replaceAll(new RegExp(`${color}(?![0-9a-f])`, "gi"), `var(--color-${name})`)
        .replaceAll(rgb(color), `var(--color-${name})`),
    svg.replaceAll(/#fff(?![0-9a-f])|(?<=[:"\s])white(?=[;"\s!])/gi, "#ffffff"),
  );
const rgb = (color: string) =>
  `rgb(${[1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)).join(", ")})`;

/** With real colors again, for a picture that leaves the page. */
const inLight = (svg: string) =>
  Object.entries(COLORS).reduce(
    (text, [color, name]) => text.replaceAll(`var(--color-${name})`, color),
    svg,
  );

let count = 0;

/** Fails when the code cannot be read. */
export async function drawDiagram(source: string): Promise<string> {
  const { default: mermaid } = await import("mermaid");
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict", // no scripts, no links, and labels are text
    suppressErrorRendering: true,
    theme: "base",
    // The real name of the font, because Mermaid measures the labels with it.
    themeVariables: { ...themeVariables, fontFamily: getComputedStyle(document.body).fontFamily },
  });
  const { svg } = await mermaid.render(`diagram-${++count}`, source);
  // The element around it has the name for screen readers.
  return inTheme(svg).replace("<svg", '<svg aria-hidden="true"');
}

/** A PNG on white, twice as large as on the page. */
export async function diagramAsPng(svg: string): Promise<Blob> {
  const box = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(svg);
  const [width, height] = box ? [Number(box[1]), Number(box[2])] : [800, 600];
  const plain = inLight(svg)
    .replace(/<svg([^>]*?) width="[^"]*"/, "<svg$1")
    .replace("<svg", `<svg width="${width}" height="${height}"`);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(plain)}`;
  await image.decode();
  const scale = Math.min(2, 4000 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = (width + 32) * scale;
  canvas.height = (height + 32) * scale;
  const context = canvas.getContext("2d")!;
  context.scale(scale, scale);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width + 32, height + 32);
  context.drawImage(image, 16, 16, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no picture")))),
  );
}
