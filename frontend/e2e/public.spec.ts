import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./helpers";

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });
    for (const path of ["/", "/sign-in", "/sign-up", "/forgot-password", "/privacy", "/terms"]) {
      test(`${path} is accessible and fits a phone`, async ({ page }) => {
        await page.goto(path);
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectAccessible(page);
        await page.setViewportSize({ width: 375, height: 800 });
        await expectAccessible(page);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
      });
    }
  });
}

test("the chosen theme stays after a reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Use dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Use light theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test.describe("the paper story", () => {
  // The scroll effects are off for people who ask for less motion, so ask for all of it here.
  test.use({ reducedMotion: "no-preference" });

  test("pages turn by button and by dragging", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    const panel = page.getByTestId("paper-panel");
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(panel.getByText("Page 2 of 5")).toBeVisible();
    await page.getByRole("button", { name: "Previous page" }).click();
    await expect(panel.getByText("Page 1 of 5")).toBeVisible();
    const box = (await panel.boundingBox())!;
    const y = box.y + box.height / 3;
    await page.mouse.move(box.x + box.width * 0.7, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.3, y, { steps: 5 });
    await page.mouse.up();
    await expect(panel.getByText("Page 2 of 5")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("scrolling asks the questions and changes the paper", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    const panel = page.getByTestId("paper-panel");
    const asked = page
      .getByRole("group", { name: "Try a question" })
      .locator('[aria-pressed="true"]');
    const questions = new Set<string>();
    const chapters = new Set<string>();
    for (let step = 0; step < 34; step++) {
      await page.mouse.wheel(0, 180);
      await page.waitForTimeout(60);
      questions.add(await asked.innerText());
      chapters.add((await panel.getAttribute("data-chapter"))!);
    }
    expect(questions.size).toBe(5);
    expect([...chapters]).toEqual(["0", "1", "2", "3", "4"]);
    await expect(
      page.getByRole("heading", { name: "From a file you never finished to a straight answer" }),
    ).toBeAttached();
    expect(errors).toEqual([]);
  });
});

test.describe("intro and footer", () => {
  test.use({ reducedMotion: "no-preference" });
  const html = (page: Page) => page.locator("html");

  test("the intro plays on load and reload, then gets out of the way", async ({ page }) => {
    for (const open of [() => page.goto("/"), () => page.reload()]) {
      await open();
      await expect(html(page)).toHaveAttribute("data-intro", "");
      await expect(html(page)).not.toHaveAttribute("data-intro", "", { timeout: 6000 });
    }
    // Not when coming back by a link, and not on the way to a section.
    await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
    await page.waitForURL("**/privacy");
    await page.getByRole("banner").getByRole("link", { name: "AskMyStuff" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Ask your files");
    await expect(html(page)).not.toHaveAttribute("data-intro", "");
    await page.goto("/privacy");
    await page.goto("/#questions");
    await expect(html(page)).not.toHaveAttribute("data-intro", "");
  });

  test("the cursor inks the name at the bottom, and the ink dries", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/privacy");
    const name = page.getByTestId("wordmark");
    const yellow = () =>
      name.evaluate((canvas: HTMLCanvasElement) => {
        const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
        let count = 0;
        for (let i = 0; i < data.length; i += 4)
          if (data[i] > 220 && data[i + 1] > 190 && data[i + 2] < 130) count++;
        return count;
      });
    await name.scrollIntoViewIfNeeded();
    await expect.poll(yellow).toBeGreaterThan(500); // the stroke that is drawn by itself
    await expect.poll(yellow, { timeout: 8000 }).toBe(0);
    const box = (await name.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.55);
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.55, { steps: 8 });
    await expect.poll(yellow).toBeGreaterThan(500);
    await expect.poll(yellow, { timeout: 8000 }).toBe(0);
    expect(errors).toEqual([]);
  });

  test("the footer names the maker and links to them", async ({ page }) => {
    await page.goto("/privacy");
    const footer = page.getByRole("contentinfo");
    await expect(footer).toContainText("Akshar Bhesaniya");
    for (const [name, href] of [
      ["Portfolio", "https://www.aksharbhesaniya.com/"],
      ["GitHub", "https://github.com/Akshar2325"],
      ["LinkedIn", "https://www.linkedin.com/in/akshar-bhesaniya/"],
    ])
      await expect(footer.getByRole("link", { name })).toHaveAttribute("href", href);
  });
});

test("search engines find what they need", async ({ page, request }) => {
  for (const path of ["/", "/privacy", "/terms"]) {
    await page.goto(path);
    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(new URL(canonical!).pathname).toBe(path);
    expect(await page.locator('meta[name="description"]').getAttribute("content")).toBeTruthy();
    const image = await page.locator('meta[property="og:image"]').first().getAttribute("content");
    const picture = await request.get(new URL(image!).pathname);
    expect(picture.headers()["content-type"]).toBe("image/png");
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
  }
  await page.goto("/");
  const facts = await page.locator('script[type="application/ld+json"]').innerText();
  const types = JSON.parse(facts)["@graph"].map((item: { "@type": string }) => item["@type"]);
  expect(types).toEqual(["Person", "WebSite", "WebApplication", "HowTo", "FAQPage"]);

  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Sitemap:");
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap.match(/<loc>/g)).toHaveLength(5);
  await page.goto("/forgot-password");
  await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(1);
});

test("AI agents get plain text versions", async ({ request }) => {
  const home = await request.get("/index.md");
  expect(home.headers()["content-type"]).toContain("text/markdown");
  expect(await home.text()).toContain("# AskMyStuff");
  const asked = await request.get("/privacy", { headers: { accept: "text/markdown" } });
  expect(await asked.text()).toMatch(/^# What happens to your files/);
  for (const path of ["/llms.txt", "/llm.txt"]) {
    expect(await (await request.get(path)).text()).toMatch(/^# AskMyStuff\n\n> /);
  }
  const everything = await (await request.get("/llms-full.txt")).text();
  expect(everything).toContain("# Terms of use");
});

test("the site can be installed and explains itself offline", async ({
  page,
  context,
  request,
}) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  for (const image of [...manifest.icons, ...manifest.screenshots]) {
    expect((await request.get(image.src)).headers()["content-type"]).toBe("image/png");
  }
  await page.goto("/");
  await page.getByRole("button", { name: "Install app" }).first().click();
  await page.keyboard.press("Escape");

  const works = await page.evaluate(() =>
    Promise.race([
      navigator.serviceWorker.ready.then(() => true),
      new Promise<boolean>((done) => setTimeout(() => done(false), 5000)),
    ]),
  );
  // "pnpm dev" has no service worker. CI runs the production build, where it must be there.
  test.skip(!works && !process.env.CI, "needs the production build");
  expect(works).toBe(true);
  await context.setOffline(true);
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/offline|connection/i);
});
