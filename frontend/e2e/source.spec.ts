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
