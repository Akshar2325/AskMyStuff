import type { PDFDocumentProxy } from "pdfjs-dist";
import { expect, it, vi } from "vitest";
import { drawPage } from "@/lib/pdf";

/** A page that is drawn when `finish` is called. */
function fakePdf() {
  const cleanup = vi.fn();
  let canvas: HTMLCanvasElement | undefined;
  const drawing = Promise.withResolvers<void>();
  const page = {
    cleanup,
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
    render: (options: { canvas: HTMLCanvasElement }) => {
      canvas = options.canvas;
      return { promise: drawing.promise, cancel: () => drawing.reject(new Error("cancelled")) };
    },
  };
  const pdf = { getPage: async () => page } as unknown as PDFDocumentProxy;
  return { pdf, cleanup, finish: drawing.resolve, canvas: () => canvas };
}

it("frees the pictures of a page once it is drawn", async () => {
  const { pdf, cleanup, finish } = fakePdf();
  const { picture } = drawPage(pdf, 1, 300);
  await vi.waitFor(() => expect(cleanup).not.toHaveBeenCalled());
  finish();
  expect((await picture)?.canvas.width).toBe(300);
  expect(cleanup).toHaveBeenCalledOnce();
});

it("frees them too when the drawing is cancelled halfway", async () => {
  const { pdf, cleanup, canvas } = fakePdf();
  const { picture, cancel } = drawPage(pdf, 1, 300);
  await vi.waitFor(() => expect(canvas()).toBeDefined());
  cancel();
  await expect(picture).rejects.toThrow("cancelled");
  expect(cleanup).toHaveBeenCalledOnce();
  expect(canvas()!.width).toBe(0);
});
