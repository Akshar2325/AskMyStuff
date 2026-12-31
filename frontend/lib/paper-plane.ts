/** A paper plane between a source number in the chat and the panel that shows the source. */
type Point = { x: number; y: number };

const PLANE = `<svg viewBox="0 0 28 28" width="30" height="30" stroke-width="1.5" stroke-linejoin="round">
<path d="M3 4 26 14 3 24 8 14z" fill="var(--color-canvas)" stroke="var(--color-ink)"/>
<path d="M8 14 26 14 3 24z" fill="var(--color-yellow)" stroke="var(--color-ink)"/></svg>`;

const middle = (box: DOMRect): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

function fly(from: Point, to: Point) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  const plane = document.createElement("div");
  plane.ariaHidden = "true";
  plane.dataset.plane = "";
  plane.innerHTML = PLANE;
  const top = Math.max(24, Math.min(from.y, to.y) - 90);
  Object.assign(plane.style, {
    position: "fixed",
    left: "0",
    top: "0",
    zIndex: "60",
    pointerEvents: "none",
    // The nose follows the curve.
    offsetPath: `path("M${from.x} ${from.y}Q${(from.x + to.x) / 2} ${top} ${to.x} ${to.y}")`,
  });
  document.body.append(plane);
  const flight = plane.animate(
    [
      { offsetDistance: "0%", scale: 0.4, opacity: 0 },
      { scale: 1, opacity: 1, offset: 0.2 },
      { scale: 1, opacity: 1, offset: 0.8 },
      { offsetDistance: "100%", scale: 0.5, opacity: 0 },
    ],
    { duration: 620, easing: "cubic-bezier(0.45, 0.05, 0.35, 1)" },
  );
  flight.finished.finally(() => plane.remove()).catch(() => {});
  return flight;
}

/** Where the plane lands in the panel, and starts from on its way back: beside the file name. */
function harbor(panel: HTMLElement): Point {
  return { x: window.innerWidth - panel.offsetWidth + 48, y: 44 };
}

/** From the pressed number to the panel, which is on the page a moment later. */
export function flyToPanel(from: Element, panel: () => HTMLElement | null) {
  const start = middle(from.getBoundingClientRect());
  requestAnimationFrame(() => {
    const target = panel();
    if (target) fly(start, harbor(target));
  });
}

/** Back to the number of this passage, if it is in sight. */
export function flyBack(panel: HTMLElement, chunk: string, pressed: HTMLElement | null) {
  const start = harbor(panel);
  // The chat gets the room of the panel first, which moves its lines.
  requestAnimationFrame(() => {
    const all = [...document.querySelectorAll<HTMLElement>(`[data-chunk="${CSS.escape(chunk)}"]`)];
    const seen = all.filter((item) => {
      const box = item.getBoundingClientRect(); // empty for a source that is not shown
      const { y } = middle(box);
      return box.width > 0 && y > 48 && y < window.innerHeight - 140;
    });
    const home = seen.find((item) => item === pressed) ?? seen[0];
    if (!home) return;
    const flight = fly(start, middle(home.getBoundingClientRect()));
    flight?.finished
      .then(() => home.animate([{}, { scale: 1.25 }, {}], { duration: 260, easing: "ease-out" }))
      .catch(() => {});
  });
}
