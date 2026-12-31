import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, signUp } from "./helpers";

type Cited = { quotes: string[]; weak: boolean };

/** Opens the source of a question about the lease. The answer is the real one unless `change` is
 *  given, because offline mode always answers with a line of the file. */
async function openSource(page: Page, question: string, change?: (citation: Cited) => void) {
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  const file = readFileSync("public/samples/rental-agreement.pdf");
  const api = page.request;
  const made = await api.post("/api/v1/documents/upload-url", {
    data: { name: "lease.pdf", size: file.length },
  });
  const { document, upload_url } = await made.json();
  await api.put(upload_url, { data: file });
  await api.post(`/api/v1/documents/${document.id}/complete`);
  await expect
    .poll(async () => (await (await api.get(`/api/v1/documents/${document.id}`)).json()).status)
    .toBe("ready");
  const thread = await (await api.post("/api/v1/threads", { data: { title: question } })).json();
  await api.post("/api/v1/chat", { data: { thread_id: thread.id, text: question } });
  if (change) {
    await page.route(`**/api/v1/threads/${thread.id}`, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      for (const { data } of json.messages.at(-1).parts) data?.citations?.forEach(change);
      await route.fulfill({ response, json });
    });
  }
  await page.goto(`/app/chat/${thread.id}`);
  await expect(page.getByRole("article")).toBeVisible();
  return {
    open: () =>
      page
        .getByRole("button", { name: /^Source 1/ })
        .first()
        .click(),
    panel: page.getByLabel("Source", { exact: true }),
  };
}

const deposit = "How many days does the landlord have to return the deposit?";

/** A page with a grey box and no words, like a scan. */
const scan = `%PDF-1.4
1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj
2 0 obj <</Type/Pages/Kids[3 0 R]/Count 1>> endobj
3 0 obj <</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]/Contents 4 0 R>> endobj
4 0 obj <</Length 29>> stream
0.6 g 40 100 220 200 re f
endstream endobj
trailer <</Root 1 0 R>>
%%EOF`;

test("the cited line is marked on the real page", async ({ page }) => {
  const reader: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/pdfjs/")) reader.push(request.url());
  });
  const { open, panel } = await openSource(page, deposit);
  expect(reader).toEqual([]); // the PDF reader is large, so it waits until someone opens a source
  await open();

  const sheet = panel.getByRole("region", { name: "Page 1 of lease.pdf" });
  const marks = sheet.locator("[data-mark=line]");
  await expect(marks.first()).toBeInViewport();
  expect(reader.length).toBeGreaterThan(0);
  await expect(sheet.locator("mark")).toContainText("within 21 days");
  // The line about the 21 days starts at the left margin, 64% down the page.
  const place = () =>
    marks.first().evaluate((mark) => {
      const [line, paper] = [mark, mark.parentElement!].map((e) => e.getBoundingClientRect());
      return {
        left: (line.left - paper.left) / paper.width,
        top: (line.top - paper.top) / paper.height,
        width: paper.width,
      };
    });
  const before = await place();
  expect(before.left).toBeCloseTo(0.12, 1);
  expect(before.top).toBeCloseTo(0.635, 1);
  await expectAccessible(page);

  await panel.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(async () => (await place()).width / before.width).toBeCloseTo(1.25, 1);
  expect((await place()).top).toBeCloseTo(before.top, 2);
  await panel.getByRole("button", { name: "Fit width" }).click();
  await expect.poll(async () => (await place()).width).toBe(before.width);

  await panel.getByRole("button", { name: "Next page" }).click();
  await expect(panel.getByRole("region", { name: "Page 2 of lease.pdf" })).toBeVisible();
  await expect(marks).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Next page" })).toBeDisabled();
  await panel.getByRole("button", { name: "Back to the marked page 1" }).click();
  await expect(marks.first()).toBeInViewport();

  await panel.getByRole("tab", { name: "Page" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(panel.getByRole("region", { name: "Passage" }).locator("mark").first()).toHaveText(
    /within 21 days/,
  );
  await expectAccessible(page);
});

test("on a phone every marked line is in view, also one that is longer than the first", async ({
  page,
}) => {
  const { open, panel } = await openSource(page, "When will I get my deposit back?");
  await page.setViewportSize({ width: 375, height: 740 });
  await open();
  const sheet = panel.getByRole("region", { name: "Page 1 of lease.pdf" });
  const marks = sheet.locator("[data-mark=line]");
  await expect(marks.first()).toBeInViewport();
  expect(await marks.count()).toBeGreaterThan(2);
  const outside = await marks.evaluateAll((lines) => {
    const area = lines[0].closest<HTMLElement>("[role=region]")!;
    const left = area.getBoundingClientRect().left + (area.offsetWidth - area.clientWidth) / 2;
    return lines
      .map((line) => line.getBoundingClientRect())
      .filter((line) => line.left < left || line.right > left + area.clientWidth).length;
  });
  expect(outside).toBe(0);
});

test("in the dark the stroke covers the whole letters", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const { open, panel } = await openSource(page, deposit);
  await open();
  await panel.getByRole("tab", { name: "Text" }).click();
  const mark = panel.getByRole("region", { name: "Passage" }).locator("mark").first();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(mark).toHaveCSS("background-size", "100% 100%");
  // Taller than the letters of the font, so that Hindi signs above the line are covered too.
  await expect(mark).not.toHaveCSS("padding-top", "0px");
});

test("an answer in other words marks the whole passage and says so", async ({ page }) => {
  const { open, panel } = await openSource(page, deposit, (citation) => (citation.quotes = []));
  await page.setViewportSize({ width: 375, height: 740 });
  await open();
  await expect(panel.locator("[data-mark=passage]")).toHaveCount(1);
  await expect(panel.locator("[data-mark=line]")).toHaveCount(0);
  const note = panel.getByText("The answer sums up this passage, so the whole passage is marked.");
  await expect(note).toBeVisible();
  await expectAccessible(page);
  // Nothing may make the phone scroll sideways, only the page inside.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await panel.getByRole("tab", { name: "Text" }).click();
  await expect(note).toBeVisible();
  await expect(panel.locator("mark")).toHaveCount(0);
});

test("a scan, a broken file and a deleted file are explained", async ({ page }) => {
  const { open, panel } = await openSource(page, deposit);
  const close = () => panel.getByRole("button", { name: "Close source" }).click();
  const file = "**/api/v1/documents/*/file";
  const answerWith = async (reply: { status?: number; body?: string; json?: object } | null) => {
    await page.unroute(file);
    await page.route(file, (route) =>
      reply ? route.fulfill({ contentType: "application/pdf", ...reply }) : route.abort(),
    );
    await page.reload();
    await open();
  };

  await answerWith({ body: scan });
  await expect(panel.getByText("This page is a scan, so the line cannot be")).toBeVisible({
    timeout: 20_000,
  });
  await panel.getByRole("button", { name: "Show the text" }).click();
  await expect(panel.locator("mark").first()).toContainText("within 21 days");
  await close();

  await answerWith({ body: "%PDF-1.4 nothing here" });
  await expect(panel.getByText("This PDF could not be drawn here.")).toBeVisible({
    timeout: 20_000,
  });
  await expectAccessible(page);
  await close();

  await answerWith(null);
  await expect(panel.getByRole("alert")).toContainText("Can't reach the server");
  await page.unroute(file);
  await panel.getByRole("button", { name: "Try again" }).click();
  await expect(panel.locator("[data-mark=line]").first()).toBeInViewport();
  await close();

  await answerWith({ status: 404, json: { error: { code: "not_found", message: "Gone" } } });
  await expect(panel.getByText("This file was deleted, so its page cannot be")).toBeVisible({
    timeout: 20_000,
  });
  await expect(panel.locator("mark")).toContainText("within 21 days");
  await expect(panel.getByRole("link", { name: /Open the original/ })).toHaveCount(0);
});

test("an answer that rests on one weak source asks to be checked", async ({ page }) => {
  const { panel } = await openSource(page, deposit, (citation) => (citation.weak = true));
  const answer = page.getByRole("article");
  await expect(answer).toContainText("Based on one passage that matches only loosely.");
  await expectAccessible(page);
  await answer.getByRole("button", { name: "Open it to check" }).click();
  await expect(panel.getByRole("region", { name: "Page 1 of lease.pdf" })).toBeVisible();
});

test("an answer with a good source has no label", async ({ page }) => {
  await openSource(page, deposit);
  await expect(page.getByRole("article")).toContainText("21 days");
  await expect(page.getByText("matches only loosely")).toHaveCount(0);
});

test("the panel is made wider and narrower, and the chat keeps its room", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 850 });
  const { open, panel } = await openSource(page, deposit);
  await open();
  const edge = page.getByRole("separator", { name: "Resize the source" });
  const width = async () => (await panel.boundingBox())!.width;
  const chat = async () => (await page.getByRole("log").locator("..").boundingBox())!.width;
  await page.waitForTimeout(400); // it has slid in
  const before = await width();
  await edge.press("ArrowLeft");
  await expect.poll(width).toBeCloseTo(before + 16, 0);
  await edge.press("ArrowRight");
  await expect.poll(width).toBeCloseTo(before, 0);

  const drag = async (to: number) => {
    const box = (await edge.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, 400);
    await page.mouse.down();
    await page.mouse.move(to, 400, { steps: 6 });
    await page.mouse.up();
  };
  await drag(10); // as far as it goes, which is not over the chat
  await expect.poll(chat).toBeCloseTo(26 * 16, 0);
  await expect(panel.locator("[data-mark=line]").first()).toBeVisible();
  await expectAccessible(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/panel-wide.png` });
  await drag(1430);
  await expect.poll(width).toBeCloseTo(22 * 16, 0);
  await drag(800);
  await expect.poll(width).toBeCloseTo(640, -1);
  const chosen = await width();

  // Large, it takes the place of the chat, and gives it back as it was.
  const large = panel.locator("[data-full]");
  await panel.getByRole("button", { name: "Make the source larger" }).click();
  const room = (await page.getByRole("main").boundingBox())!.width;
  expect((await large.boundingBox())!.width).toBeCloseTo(room, 0);
  await expect(page.getByLabel("Your question")).toBeHidden();
  await expect(edge).toHaveCount(0);
  await expectAccessible(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/clean-large.png` });
  await panel.getByRole("button", { name: "Show the chat again" }).click();
  await expect(page.getByLabel("Your question")).toBeVisible();
  await expect.poll(width).toBeCloseTo(chosen, 0);

  // Kept for the next source, also after a reload. In a smaller window the chat still has its room.
  await page.reload();
  await open();
  await expect.poll(width).toBeCloseTo(chosen, 0);
  await page.setViewportSize({ width: 1120, height: 800 });
  await expect.poll(chat).toBeCloseTo(26 * 16, 0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

for (const [device, size] of [
  ["a computer", { width: 1440, height: 850 }],
  ["a phone", { width: 390, height: 800 }],
] as const)
  test.describe(`on ${device}`, () => {
    test.use({ viewport: size, reducedMotion: "no-preference" });
    test("a paper plane brings the source and takes it back", async ({ page }) => {
      const { open, panel } = await openSource(page, deposit);
      const flights = await page.evaluateHandle(() => {
        const seen: string[] = [];
        new MutationObserver((changes) => {
          for (const node of changes.flatMap((change) => [...change.addedNodes]))
            if (node instanceof HTMLElement && node.dataset.plane !== undefined)
              seen.push(node.style.offsetPath);
        }).observe(document.body, { childList: true });
        return seen;
      });
      const count = () => flights.evaluate((seen) => seen.length);
      await open();
      await expect.poll(count).toBe(1);
      if (process.env.SHOT) {
        await page.waitForTimeout(150);
        await page.screenshot({ path: `${process.env.SHOT}/panel-plane-${size.width}.png` });
      }
      await expect(panel.locator("[data-mark=line]").first()).toBeInViewport();
      await expect(page.locator("[data-plane]")).toHaveCount(0); // it is gone when it has landed
      const shown = page.locator("#source-panel");
      await expect(shown).toHaveCSS("animation-name", "panel-in");

      await panel.getByRole("button", { name: "Close source" }).click();
      await expect.poll(count).toBe(2);
      await expect(shown).toHaveCount(0);
      await expect(page.locator("[data-plane]")).toHaveCount(0);
      if (size.width < 1000) return; // there the source covers the chat
      // The first flight goes to the right and the second one back to the left.
      const ways = await flights.evaluate((seen) =>
        seen.map((path) => {
          const numbers = path.match(/-?[\d.]+/g)!.map(Number);
          return Math.sign(numbers.at(-2)! - numbers[0]);
        }),
      );
      expect(ways).toEqual([1, -1]);
    });
  });

test("of many sources the first three are shown, and the rest in a box", async ({ page }) => {
  const { panel } = await openSource(page, deposit);
  // The offline answer has one source, so it is repeated here.
  await page.route(/\/api\/v1\/threads\/[^/]+$/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    for (const { data } of json.messages.at(-1).parts) {
      if (!data?.citations) continue;
      const [first] = data.citations;
      data.citations = Array.from({ length: 12 }, (_, index) => ({
        ...first,
        id: `S${index + 1}`,
        number: index + 1,
        document_id: index < 8 ? first.document_id : first.document_id.replace(/.$/, "x"),
        document_name: index < 8 ? "lease.pdf" : "house-rules.pdf",
      }));
    }
    await route.fulfill({ response, json });
  });
  await page.reload();
  const list = page.getByRole("list", { name: "Sources" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/panel-few.png` });
  await page.emulateMedia({ media: "print" });
  await expect(list.getByRole("listitem")).toHaveCount(12); // the numbers in the text need them all
  await page.emulateMedia({ media: "screen" });

  await page.getByRole("button", { name: "Show all 12 sources" }).click();
  const box = page.getByRole("dialog", { name: "All sources" });
  await expect(box.getByRole("listitem")).toHaveCount(12);
  await expect(box.getByRole("heading", { level: 3 })).toHaveText(["lease.pdf", "house-rules.pdf"]);
  await expectAccessible(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/panel-all.png` });
  await box.getByRole("listitem").nth(4).getByRole("button").click();
  await expect(box).toHaveCount(0);
  await expect(panel.getByText("Source 5 of 12")).toBeVisible();
});
