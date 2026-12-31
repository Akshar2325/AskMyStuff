import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import type { Mark, PageText, TextRun } from "./pdf-marks";

/** The largest canvas that every phone can draw, in pixels. */
const MAX_PIXELS = 16_000_000;

/** Starts to read a PDF. pdf.js is large, so it is only loaded when someone looks at a page. */
export async function openPdf(bytes: Uint8Array): Promise<PDFDocumentLoadingTask> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // scripts/pdf-assets.mjs copies these files at every build.
  const assets = `/pdfjs/${pdfjs.version}/`;
  pdfjs.GlobalWorkerOptions.workerSrc = `${assets}pdf.worker.min.mjs`;
  return pdfjs.getDocument({
    data: bytes.slice(), // pdf.js takes its bytes away from the page, and the next source needs them
    cMapUrl: `${assets}cmaps/`,
    standardFontDataUrl: `${assets}standard_fonts/`,
    wasmUrl: `${assets}decoders/`,
    useWasm: false, // the content policy of this site does not allow it
    verbosity: 0,
  });
}

export async function readPage(pdf: PDFDocumentProxy, number: number): Promise<PageText> {
  const page = await pdf.getPage(number);
  const { items, styles } = await page.getTextContent();
  const runs = items.filter((item): item is TextRun => "str" in item);
  return { page: number, sheet: page.getViewport({ scale: 1 }), runs, styles };
}

/** Draws a page out of sight, so the old picture stays until the new one is complete. Set the width of
 *  the canvas to 0 after use: browsers are slow to give its memory back. */
export function drawPage(pdf: PDFDocumentProxy, number: number, width: number) {
  let cancelled = false;
  let stop = () => {};
  const picture = (async () => {
    const page = await pdf.getPage(number);
    const sheet = page.getViewport({ scale: 1 });
    const height = (width / sheet.width) * sheet.height;
    const density = Math.min(window.devicePixelRatio, Math.sqrt(MAX_PIXELS / (width * height)));
    const viewport = page.getViewport({ scale: (width / sheet.width) * density });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    if (cancelled) return null;
    const task = page.render({ canvas, viewport });
    stop = () => task.cancel();
    try {
      await task.promise;
      return { canvas, sheet };
    } catch (error) {
      canvas.width = 0;
      throw error;
    } finally {
      // pdf.js keeps the pictures of every page it has drawn, and a scan has 15 MB of them.
      page.cleanup();
    }
  })();
  return {
    /** Null when it was cancelled before it began. */
    picture,
    cancel: () => {
      cancelled = true;
      stop();
    },
  };
}

/** How wide a text is. A drawn page has loaded its fonts, so this is close to exact. */
export function measureIn(styles: PageText["styles"]) {
  const context = document.createElement("canvas").getContext("2d")!;
  return (text: string, fontName: string) => {
    context.font = `100px "${fontName}", ${styles[fontName]?.fontFamily ?? "serif"}`;
    return context.measureText(text).width;
  };
}

/** True where a part of the picture is dark, such as a slide with white words. */
export function isDark(canvas: HTMLCanvasElement, mark: Mark): boolean {
  const small = document.createElement("canvas");
  small.width = small.height = 8;
  const context = small.getContext("2d")!;
  const [x, width] = [mark.left, mark.width].map((part) => (part / 100) * canvas.width);
  const [y, height] = [mark.top, mark.height].map((part) => (part / 100) * canvas.height);
  context.drawImage(canvas, x, y, width, height, 0, 0, 8, 8);
  const { data } = context.getImageData(0, 0, 8, 8);
  let light = 0;
  let inside = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue; // beside the page
    light += data[i] * 0.3 + data[i + 1] * 0.6 + data[i + 2] * 0.1;
    inside++;
  }
  return inside > 0 && light / inside < 110;
}
