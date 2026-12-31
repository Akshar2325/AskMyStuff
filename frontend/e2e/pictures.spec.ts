import { readFileSync, writeFileSync } from "node:fs";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { signUp } from "./helpers";

/**
 * Takes the pictures of the tour again, from the real app with the sample files:
 * PICTURES=1 pnpm test:e2e pictures. They are written to public/pictures/. Look at each before
 * you commit it.
 */
test.skip(!process.env.PICTURES, "only when the pictures should be taken again");
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 });

const PHONE = { viewport: { width: 390, height: 800 }, deviceScaleFactor: 2 };

/** Chrome writes WebP, which is a fifth of the size of a PNG. */
async function save(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  const png = await page.screenshot({ animations: "disabled" });
  const bytes = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.9 });
    return [...new Uint8Array(await blob.arrayBuffer())];
  }, png.toString("base64"));
  writeFileSync(`public/pictures/${name}.webp`, Buffer.from(bytes));
}

/** The person in the pictures. Without a key the app would say that it is in offline mode. */
const asSam = (page: Page) =>
  page.route("**/api/v1/account", async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const account = await response.json();
    await route.fulfill({
      response,
      json: { ...account, name: "Sam", email: "sam@example.com", ai_mode: "gemini" },
    });
  });

const theme = (page: Page, name: "light" | "dark") =>
  page.evaluate((value) => localStorage.setItem("theme", value), name);

async function upload(page: Page, name: string, data: Buffer | string, project_id?: string) {
  const file = Buffer.from(data);
  const api = page.request;
  const made = await api.post("/api/v1/documents/upload-url", {
    data: { name, size: file.length, project_id },
  });
  expect(made.ok(), await made.text()).toBe(true);
  const { document, upload_url } = await made.json();
  await api.put(upload_url, { data: file });
  await api.post(`/api/v1/documents/${document.id}/complete`);
  await expect
    .poll(async () => (await (await api.get(`/api/v1/documents/${document.id}`)).json()).status)
    .toBe("ready");
}

const sample = (name: string) => readFileSync(`public/samples/${name}`);

async function ask(page: Page, text: string, project_id?: string) {
  const made = await page.request.post("/api/v1/threads", { data: { title: text, project_id } });
  const thread = await made.json();
  await page.request.post("/api/v1/chat", { data: { thread_id: thread.id, text } });
  return `/app/chat/${thread.id}`;
}

/** Someone with three projects and a few files. */
async function moveIn(page: Page) {
  await asSam(page);
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  const project = async (name: string) =>
    (await (await page.request.post("/api/v1/projects", { data: { name } })).json()).id as string;
  const [flat, biology, work] = [
    await project("Flat move"),
    await project("Biology 201"),
    await project("Booking API"),
  ];
  await upload(page, "rental-agreement.pdf", sample("rental-agreement.pdf"), flat);
  await upload(page, "biology-lecture-notes.docx", sample("biology-lecture-notes.docx"), biology);
  await upload(page, "fernhill-api-handbook.md", sample("fernhill-api-handbook.md"), work);
  await upload(
    page,
    "moving-checklist.txt",
    "Moving checklist\n\nCancel the internet contract four weeks before the move.\nRead the meters on the day of the handover and take a photo of each.\n",
    flat,
  );
  await upload(
    page,
    "bicycle-warranty.txt",
    "Bicycle warranty\n\nThe frame has a warranty of five years. Tyres, chains and brake pads are not covered.\nKeep the receipt, because the shop asks for it.\n",
  );
  return { flat, biology, work };
}

const source = (page: Page) => page.getByRole("button", { name: /^Source 1/ }).first();
const marked = (page: Page) => page.locator("[data-mark=line]").first();
const DEPOSIT = "How many days does the landlord have to return the deposit?";

test("the app on a computer", async ({ page, browser }) => {
  const { flat, biology } = await moveIn(page);

  const deposit = await ask(page, DEPOSIT, flat);
  const energy = await ask(page, "What is the net gain from glycolysis?", biology);
  const missing = await ask(page, "How many requests per minute does the API allow?", flat);

  await page.goto(deposit);
  await source(page).click();
  await expect(marked(page)).toBeInViewport();
  await save(page, "ask-your-pdf-answer-with-source");

  await page.goto(energy);
  await page.getByRole("article").getByRole("button", { expanded: false }).first().click();
  await save(page, "every-step-of-an-answer");

  await page.goto(missing);
  await expect(page.getByText("I couldn't find this in your files.")).toBeVisible();
  await save(page, "answer-not-in-your-files");

  await page.goto("/app/files");
  await expect(page.getByText("bicycle-warranty.txt")).toBeVisible();
  await save(page, "your-pdf-word-and-text-files");

  await page.goto(`/app/projects/${flat}`);
  await expect(page.getByRole("link", { name: "moving-checklist.txt" })).toBeVisible();
  await save(page, "project-with-its-own-files");

  await page.goto(deposit);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share this chat" });
  await dialog.getByRole("button", { name: "Create link" }).click();
  const link = dialog.getByLabel("Link to the shared chat");
  await expect(link).toHaveValue(/\/share\//);
  const stranger = await visitor(browser);
  await stranger.goto(await link.inputValue());
  await save(stranger, "shared-chat-read-only");

  await page.goto("/app/settings#security");
  await page.getByRole("button", { name: "Set up", exact: true }).click();
  const setup = page.getByRole("dialog", { name: "Set up an authenticator app" });
  await expect(setup.getByRole("img", { name: /QR code/ })).toBeVisible();
  await save(page, "two-step-login-authenticator-app");

  await theme(page, "dark");
  await page.goto(deposit);
  await source(page).click();
  await expect(marked(page)).toBeInViewport();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.waitForTimeout(800); // the page is drawn again, sharper
  await marked(page).scrollIntoViewIfNeeded();
  await save(page, "pdf-sentence-highlighted-dark-mode");
});

const visitor = async (browser: Browser, options = {}) =>
  (
    await browser.newContext({
      baseURL: test.info().project.use.baseURL,
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1.5,
      ...options,
    })
  ).newPage();

test("the website", async ({ page, context, baseURL }) => {
  await page.goto("/");
  await expect(page.locator("canvas").first()).toBeVisible();
  await page.waitForTimeout(3000); // the paper is drawn
  await save(page, "askmystuff-home-page");
  await context.addCookies([{ name: "NEXT_LOCALE", value: "hi", url: baseURL! }]);
  await page.reload();
  await expect(page.locator("canvas").first()).toBeVisible();
  await page.waitForTimeout(3000);
  await page.getByRole("banner").getByRole("button").first().click();
  await expect(page.getByRole("menu")).toBeVisible();
  await save(page, "ten-languages-hindi");
});

/** For articles and posts about the app. The drawing is the one of components/logo.tsx. */
const LOGOS = {
  light: { page: "#ffffff", ink: "#181d26", line: "#f4d35e" },
  dark: { page: "#181d26", ink: "#ffffff", line: "#f4d35e" },
  yellow: { page: "#f4d35e", ink: "#181d26", line: "#ffffff" },
};

test.describe("the logo", () => {
  test.use({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 });
  test("in three colors", async ({ page }) => {
    await page.goto("/privacy"); // for the font
    for (const [name, color] of Object.entries(LOGOS)) {
      await page.evaluate(({ page, ink, line }) => {
        document.body.innerHTML = `<div style="position:fixed;inset:0;display:flex;align-items:center;
          justify-content:center;gap:44px;background:${page};color:${ink};font-size:132px;font-weight:500;
          letter-spacing:-0.02em"><svg viewBox="0 0 20 24" width="140" height="168" fill="none"
          stroke="${ink}" stroke-width="1.5"><path d="M1 1h12l6 6v16H1z"/><path d="M4 11h12v4.500H4z"
          fill="${line}" stroke="none"/><path d="M4.500 7.500h5M4.500 19h8"/></svg>AskMyStuff</div>`;
      }, color);
      await save(page, `askmystuff-logo-${name}`);
    }
  });
});

test.describe("a phone", () => {
  test.use(PHONE);
  test("the app on a phone", async ({ page }) => {
    const { flat } = await moveIn(page);
    const deposit = await ask(page, DEPOSIT, flat);
    await page.goto(deposit);
    await expect(source(page)).toBeVisible();
    await save(page, "phone-chat-with-your-files");
    await source(page).click();
    await expect(marked(page)).toBeInViewport();
    await save(page, "phone-pdf-sentence-highlighted");
    await theme(page, "dark");
    await page.goto("/app/files");
    await expect(page.getByText("bicycle-warranty.txt")).toBeVisible();
    await save(page, "phone-files-dark-mode");
  });
});
