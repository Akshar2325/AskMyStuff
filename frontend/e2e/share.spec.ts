import { type Browser, expect, type Page, test } from "@playwright/test";
import { expectAccessible, signUp } from "./helpers";

const FEE = "How much is the late fee?";

/** A chat with one answered question. */
async function askFirst(page: Page) {
  await signUp(page);
  await page.getByRole("button", { name: "Add your first file" }).click();
  await page.locator("input[type=file]").setInputFiles("public/samples/rental-agreement.pdf");
  await page.getByRole("button", { name: "Start asking" }).click({ timeout: 30_000 });
  await page.waitForURL("**/app");
  await ask(page, FEE, 1);
}

async function ask(page: Page, question: string, answers: number) {
  await page.getByLabel("Your question").fill(question);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Copy answer" })).toHaveCount(answers, {
    timeout: 30_000,
  });
}

async function shareLink(page: Page) {
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share this chat" });
  await expect(dialog.getByRole("listitem")).toHaveText("rental-agreement.pdf");
  await dialog.getByRole("button", { name: "Create link" }).click();
  const link = dialog.getByLabel("Link to the shared chat");
  await expect(link).toHaveValue(/\/share\/[\w-]{43}$/);
  return { dialog, url: await link.inputValue() };
}

/** Someone else, on another computer. */
const visitor = async (browser: Browser, options = {}) =>
  (await browser.newContext(options)).newPage();

test("a chat is shared, read by a stranger, updated and turned off", async ({
  page,
  browser,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await askFirst(page);
  const { dialog, url } = await shareLink(page);
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Copy link" }).click();
  await expect(dialog.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);

  const stranger = await visitor(browser);
  const response = (await stranger.goto(url))!;
  expect(response.status()).toBe(200);
  const sent = response.headers();
  expect(sent["x-robots-tag"]).toContain("noindex");
  expect(sent["referrer-policy"]).toBe("no-referrer");
  expect(sent["cache-control"]).toContain("no-store");
  await expect(stranger.getByRole("heading", { level: 1 })).toHaveText(FEE);
  await expect(stranger.getByText("A copy shared by someone using AskMyStuff")).toBeVisible();
  await expect(stranger.getByRole("navigation")).toHaveCount(0);
  await expect(stranger.locator('meta[name="robots"]').first()).toHaveAttribute(
    "content",
    /noindex/,
  );
  await expect(stranger.locator('meta[property="og:title"]')).toHaveAttribute("content", FEE);
  await expect(stranger.locator('meta[property="og:description"]')).not.toHaveAttribute(
    "content",
    /fee|\$|late/i,
  );
  const card = stranger.getByRole("dialog", { name: "Source 1" });
  await expect(card).toBeHidden();
  await stranger
    .getByRole("article")
    .getByRole("button", { name: /^Source 1: rental-agreement.pdf, Page 1/ })
    .first()
    .click();
  await expect(card).toContainText("rental-agreement.pdf");
  await expect(card.locator("mark").first()).toContainText("late");
  await expectAccessible(stranger);
  await stranger.keyboard.press("Escape");
  await expect(card).toBeHidden();

  // What is written later stays private until the owner updates the link.
  await page.keyboard.press("Escape");
  await ask(page, "When will I get my deposit back?", 2);
  await stranger.reload();
  await expect(stranger.getByRole("article")).toHaveCount(1);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await dialog.getByRole("button", { name: "Update link" }).click();
  await expect(dialog.getByRole("button", { name: "Update link" })).toHaveCount(0);
  await stranger.reload();
  await expect(stranger.getByRole("article")).toHaveCount(2);

  await dialog.getByRole("button", { name: "Turn off link" }).click();
  await expect(dialog.getByRole("button", { name: "Create link" })).toBeVisible();
  const gone = (await stranger.reload())!;
  expect(gone.status()).toBe(404);
  await expect(stranger.getByRole("heading", { level: 1 })).toHaveText(
    "There is no shared chat here",
  );
  await expectAccessible(stranger);
});

test("a shared chat can be read without scripts and gives nothing else away", async ({
  page,
  browser,
}) => {
  await askFirst(page);
  const { url } = await shareLink(page);
  const account = await (await page.request.get("/api/v1/account")).json();
  const [file] = await (await page.request.get("/api/v1/documents")).json();

  const reader = await visitor(browser, { javaScriptEnabled: false });
  await reader.goto(url);
  await expect(reader.getByRole("article")).toContainText("late");
  await reader
    .getByRole("button", { name: /^Source 1/ })
    .first()
    .click();
  await expect(reader.getByRole("dialog", { name: "Source 1" })).toBeVisible();
  const html = await (await reader.request.get(url)).text();
  const chat = page.url().split("/").at(-1)!;
  for (const secret of [account.id, account.email, account.name, file.id, chat, "search_documents"])
    expect(html).not.toContain(secret);

  await page.request.delete("/api/v1/shares", { headers: { Origin: new URL(url).origin } });
  expect((await reader.goto(url))!.status()).toBe(404);
  await expect(reader.getByRole("article")).toHaveCount(0);
});

test("a visitor can go on to make an account", async ({ page, browser }) => {
  await askFirst(page);
  const { url } = await shareLink(page);
  const stranger = await visitor(browser, { viewport: { width: 375, height: 760 } });
  await stranger.goto(url);
  const wide = await stranger.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(375);
  await stranger.getByRole("link", { name: "See how it works" }).click();
  await stranger.waitForURL("/");
  // The page of the chat hides where it is, and the API refuses changes from an unknown place.
  await signUp(stranger);
  await stranger.getByRole("button", { name: "Skip" }).click();
  await stranger.waitForURL("**/app");
});

test("settings list every link and turn them off", async ({ page, browser }) => {
  await askFirst(page);
  const first = (await shareLink(page)).url;
  await page.keyboard.press("Escape");
  await expect(page.locator("#app-sidebar").getByRole("img", { name: "Shared" })).toBeVisible();
  await page.goto("/app");
  await ask(page, "When will I get my deposit back?", 1);
  const second = (await shareLink(page)).url;
  await page.goto("/app/settings");
  await expect(page.getByRole("link", { name: /^Open / })).toHaveCount(2);
  await expectAccessible(page);

  const stranger = await visitor(browser);
  await page.getByRole("button", { name: `Turn off the link to ${FEE}` }).click();
  await expect(page.getByRole("link", { name: /^Open / })).toHaveCount(1);
  expect((await stranger.goto(first))!.status()).toBe(404);
  expect((await stranger.goto(second))!.status()).toBe(200);

  await page.goto("/app");
  await ask(page, FEE, 1);
  await shareLink(page);
  await page.goto("/app/settings");
  await page.getByRole("button", { name: "Turn all off" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Turn all off" }).click();
  await expect(page.getByText("No link is on.")).toBeVisible();
  expect((await stranger.goto(second))!.status()).toBe(404);
});

test("on a phone the link goes to the share sheet of the system", async ({ browser }) => {
  const phone = await visitor(browser, {
    viewport: { width: 375, height: 760 },
    hasTouch: true,
    isMobile: true,
  });
  await phone.addInitScript(() => {
    navigator.share = async (data) => void Object.assign(window, { sent: data });
  });
  await askFirst(phone);
  const { dialog, url } = await shareLink(phone);
  await dialog.getByRole("button", { name: "Send" }).click();
  const sent = await phone.evaluate(() => (window as unknown as { sent: ShareData }).sent);
  expect(sent).toEqual({ title: FEE, url });
  await expectAccessible(phone);
});

test("a link that is off follows the dark theme too", async ({ browser }) => {
  const stranger = await visitor(browser, { colorScheme: "dark" });
  expect((await stranger.goto("/share/none"))!.status()).toBe(404);
  await expect(stranger.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("deleting a file says when a shared link still quotes it", async ({ page }) => {
  await askFirst(page);
  const askToDelete = async () => {
    await page.goto("/app/files");
    await page.getByRole("button", { name: "Options for rental-agreement.pdf" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    return page.getByRole("dialog", { name: "Delete this file?" });
  };
  const chat = page.url();
  await expect((await askToDelete()).getByRole("status")).toHaveCount(0);
  await page.goto(chat);
  const { url } = await shareLink(page);
  const dialog = await askToDelete();
  await expect(dialog.getByRole("status")).toContainText("1 shared link quotes this file.");
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Delete file" }).click();
  await expect(page.getByText("File deleted")).toBeVisible();
  // It is so: the copy is still there, with the name of the file.
  await page.goto(url);
  await expect(page.getByRole("article")).toContainText("rental-agreement.pdf");
});

test("a shared answer with many sources is short, and opens without scripts", async ({
  page,
  browser,
}) => {
  await askFirst(page);
  await ask(page, "Summarize rental-agreement.pdf", 2);
  const { url } = await shareLink(page);
  const reader = await visitor(browser, { javaScriptEnabled: false });
  await reader.goto(url);
  const answer = reader.getByRole("article").last();
  const sources = answer.getByRole("list", { name: "Sources" }).getByRole("button");
  const all = answer.getByText(/^Show all \d+ sources$/);
  await expect(sources).toHaveCount(3);
  const total = Number((await all.innerText()).match(/\d+/)![0]);
  expect(total).toBeGreaterThan(4);
  // A number in the text opens its card, also when its source is not in the short list.
  await answer
    .getByRole("button", { name: `Source ${total}:` })
    .first()
    .click();
  await expect(reader.getByRole("dialog", { name: `Source ${total}` })).toBeVisible();
  await reader.keyboard.press("Escape");
  if (process.env.SHOT) await reader.screenshot({ path: `${process.env.SHOT}/panel-shared.png` });
  await all.click();
  await expect(sources).toHaveCount(total);
  await expect(all).toBeHidden();
});
