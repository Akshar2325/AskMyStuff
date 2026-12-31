import { expect, test, type Page } from "@playwright/test";
import { LANGUAGE_CODES } from "../i18n/languages";
import { expectAccessible, password, signUp } from "./helpers";

// Hindi and German stand for every other language. The tests look for places and not for words,
// so a better translation does not break them.
const html = (page: Page) => page.locator("html");
/** As if the person had chosen this language before. */
const speak = (page: Page, language: string) =>
  page
    .context()
    .addCookies([
      { name: "NEXT_LOCALE", value: language, url: process.env.WEB_URL ?? "http://localhost:3000" },
    ]);
const menu = (page: Page) => page.getByRole("banner").getByRole("button", { name: "English" });

test("the language can be changed with the keyboard, on the same page, and is remembered", async ({
  page,
}) => {
  await page.goto("/privacy?from=mail#top");
  await menu(page).focus();
  await page.keyboard.press("Enter");
  const german = page.getByRole("menuitemradio", { name: "Deutsch" });
  await expect(page.getByRole("menuitemradio")).toHaveCount(LANGUAGE_CODES.length);
  await expect(page.getByRole("menuitemradio", { name: "English" })).toBeChecked();
  await expectAccessible(page);
  await page.keyboard.press("d");
  await expect(german).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(html(page)).toHaveAttribute("lang", "de");
  // The address is the same in every language.
  await expect(page).toHaveURL("/privacy?from=mail#top");

  // The other pages are in that language too, also after coming back.
  await page.getByRole("contentinfo").locator('a[href="/terms"]').click();
  await page.waitForURL("/terms");
  await expect(html(page)).toHaveAttribute("lang", "de");
  await page.goto("/");
  await expect(html(page)).toHaveAttribute("lang", "de");

  // Back to English, from the list at the end of the page.
  await page.getByRole("contentinfo").getByRole("button", { name: "English" }).click();
  await expect(html(page)).toHaveAttribute("lang", "en");
  await expect(page).toHaveURL("/");
});

test("Chrome is told not to offer Google Translate", async ({ page }) => {
  await speak(page, "fr");
  await page.goto("/");
  await expect(html(page)).toHaveAttribute("lang", "fr");
  await expect(html(page)).toHaveAttribute("translate", "no");
  await expect(page.locator('meta[name="google"]')).toHaveAttribute("content", "notranslate");
});

test("an address from when languages had their own leads to the page, in that language", async ({
  page,
  request,
}) => {
  await page.goto("/hi/privacy?from=mail");
  await expect(page).toHaveURL("/privacy?from=mail");
  await expect(html(page)).toHaveAttribute("lang", "hi");
  await page.goto("/fr");
  await expect(page).toHaveURL("/");
  await expect(html(page)).toHaveAttribute("lang", "fr");
  // Never to another site.
  const answer = await request.get("/hi//evil.example/app");
  expect(new URL(answer.url()).host).toBe(new URL(page.url()).host);

  const missing = await page.goto("/no/such/page");
  expect(missing!.status()).toBe(404);
  await expect(html(page)).toHaveAttribute("lang", "fr");
  await expect(page.getByTestId("page-run")).toBeVisible();
  // A name with a dot is no language.
  expect((await request.get("/unknown.txt")).status()).toBe(404);
});

test("public pages are made ahead in every language, so they open fast", async ({ request }) => {
  for (const path of ["/", "/privacy", "/sign-in"])
    // Asked in turn, so a page that was kept in one language would be served in another here.
    for (const language of ["en", "hi", "ja", "en", "gu"]) {
      const page = await request.get(path, { headers: { cookie: `NEXT_LOCALE=${language}` } });
      expect(page.headers()["cache-control"], path).toContain("s-maxage");
      expect(await page.text(), path).toContain(`<html lang="${language}"`);
    }
});

test("search engines find each page once", async ({ page, request }) => {
  await speak(page, "hi");
  await page.goto("/terms");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /[^/]\/terms$/);
  await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(0);
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute("content", "hi_IN");

  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap.match(/<loc>/g)).toHaveLength(6);
  // Files do not know who asks, so those for each language keep an address of their own.
  const markdown = await (await request.get("/hi/privacy.md")).text();
  expect(markdown).toMatch(/https?:\/\/[^/]+\/privacy\n/);
  const manifest = await (await request.get("/hi/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ id: "/app", lang: "hi" });
});

test.describe("a browser in Hindi", () => {
  test.use({ locale: "hi-IN" });
  test("gets Hindi first, also from a link in an email", async ({ page }) => {
    await page.goto("/");
    await expect(html(page)).toHaveAttribute("lang", "hi");
    await expect(page).toHaveURL("/");
    await page.goto("/reset-password?token=abc");
    await expect(html(page)).toHaveAttribute("lang", "hi");
    await expect(page.locator('input[name="password"]')).toBeVisible();
  });
});

test("signing in, the app and signing out stay in the language", async ({ page }) => {
  const missing: string[] = [];
  page.on("console", (message) => {
    if (/MESSAGE|intl/i.test(message.text())) missing.push(message.text());
  });
  const email = await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  await page.context().clearCookies({ name: "ams_session" });

  await speak(page, "hi");
  await page.goto("/app/files");
  await page.waitForURL("/sign-in?next=%2Fapp%2Ffiles");
  await expect(html(page)).toHaveAttribute("lang", "hi");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL("/app/files");
  await expect(html(page)).toHaveAttribute("lang", "hi");

  for (const path of ["", "/memory", "/feedback", "/chat/none", "/files/none", "/projects/none"]) {
    await page.goto(`/app${path}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
  await page.goto("/app/settings");
  await expectAccessible(page);
  await page.getByRole("main").getByRole("button", { name: "Deutsch" }).click();
  await expect(html(page)).toHaveAttribute("lang", "de");
  await expect(page).toHaveURL("/app/settings");
  await expect(page.locator("select option").first()).toHaveAttribute("value", "");
  await page.getByRole("main").getByRole("button").nth(1).click(); // Sign out
  await page.waitForURL("/");
  await expect(html(page)).toHaveAttribute("lang", "de");
  expect(missing).toEqual([]);
});

test("a fixed reply is shown in the language, and stays as it is in the API", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  const created = await page.request.post("/api/v1/threads", { data: { title: "Capital" } });
  const thread = await created.json();
  const reply = "I couldn't find this in your files.";
  await page.route(`**/api/v1/threads/${thread.id}`, (route) =>
    route.fulfill({
      json: {
        ...thread,
        messages: [
          { id: "1", role: "user", parts: [{ type: "text", text: "Capital of France?" }] },
          { id: "2", role: "assistant", parts: [{ type: "text", text: reply }] },
        ],
      },
    }),
  );
  await speak(page, "hi");
  await page.goto(`/app/chat/${thread.id}`);
  const answer = page.getByRole("article");
  await expect(answer).toBeVisible();
  const { saved } = (await import("../messages/hi.json", { with: { type: "json" } })).default as {
    saved?: { notFound: string };
  };
  await expect(answer).toContainText(saved?.notFound ?? reply);
});

test("a shared chat greets a visitor in their language, without scripts too", async ({
  page,
  browser,
}) => {
  await signUp(page);
  await page.getByRole("button", { name: "Add your first file" }).click();
  await page.locator("input[type=file]").setInputFiles("public/samples/rental-agreement.pdf");
  await page.getByRole("button", { name: "Start asking" }).click({ timeout: 30_000 });
  await page.waitForURL("**/app");
  await page.getByLabel("Your question").fill("How much is the late fee?");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Copy answer" })).toBeVisible({ timeout: 30_000 });
  const chat = page.url().split("/").at(-1);
  const made = await page.request.put(`/api/v1/threads/${chat}/share`, {
    headers: { Origin: new URL(page.url()).origin },
  });
  const { url } = await made.json();
  expect(new URL(url).pathname).toMatch(/^\/share\//); // the same link for everyone

  const reader = await browser.newContext({ locale: "hi-IN", javaScriptEnabled: false });
  const stranger = await reader.newPage();
  const answer = (await stranger.goto(url))!;
  expect(stranger.url()).toBe(url);
  expect(answer.headers()["x-robots-tag"]).toContain("noindex");
  expect(answer.headers()["referrer-policy"]).toBe("no-referrer");
  expect(answer.headers()["cache-control"]).toContain("no-store");
  await expect(html(stranger)).toHaveAttribute("lang", "hi");
  await expect(stranger.getByRole("article")).toContainText("late");
  await stranger.getByRole("article").getByRole("button").first().click();
  await expect(stranger.getByRole("dialog").locator("mark").first()).toBeVisible();
  await expect(stranger.getByRole("banner").getByRole("link").first()).toHaveAttribute("href", "/");
  await reader.close();
});

test("the second step of a sign-in stays in the language", async ({ page }) => {
  const step = { passkey: false, app: true };
  await page.route("**/api/v1/auth/sign-in", (route) =>
    route.fulfill({ json: { second_step: step } }),
  );
  let tries = 0;
  await page.route("**/api/v1/auth/second-step", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { second_step: step } });
    const [code, values] = tries++
      ? ["sign_in_again", { reason: "tries" }]
      : ["bad_code", { kind: "app" }];
    return route.fulfill({ status: 401, json: { error: { code, message: "English", values } } });
  });
  await speak(page, "hi");
  await page.goto("/sign-in?next=/app/files");
  await page.locator('input[name="email"]').fill("ann@example.com");
  await page.locator('input[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL("/sign-in/two-step?next=%2Fapp%2Ffiles");
  await expect(html(page)).toHaveAttribute("lang", "hi");
  await expectAccessible(page);
  await page.locator('input[name="code"]').fill("123456"); // sends itself
  await expect(page.getByRole("main").getByRole("alert")).not.toContainText("English");
  await page.locator('input[name="code"]').fill("654321");
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator('input[name="code"]')).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("link")).toHaveAttribute(
    "href",
    "/sign-in?next=%2Fapp%2Ffiles",
  );
});
