import { expect, test, type Page } from "@playwright/test";
import { expectAccessible } from "./helpers";

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });
    for (const path of [
      "/",
      "/tour",
      "/sign-in",
      "/sign-up",
      "/forgot-password",
      "/docs/own-domain",
      "/privacy",
      "/terms",
      "/no/such/page",
    ]) {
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
    test.slow(); // A computer without a graphics card, as in CI, draws a frame or two a second.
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
    // Someone in a hurry can skip it.
    await page.reload();
    await page.keyboard.press("Escape");
    await expect(html(page)).not.toHaveAttribute("data-intro", "", { timeout: 1000 });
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

  test("the intro moves only what the graphics card can move alone", async ({ page }) => {
    await page.goto("/", { waitUntil: "commit" });
    await page.locator(".intro-card").last().waitFor();
    const moved = await page.evaluate(() =>
      document
        .querySelector(".intro")!
        .getAnimations({ subtree: true })
        .flatMap(({ effect }) => {
          const { target, pseudoElement } = effect as KeyframeEffect;
          const card = [...document.querySelectorAll(".intro-card")].indexOf(target!);
          const skip = ["offset", "computedOffset", "easing", "composite"];
          const names = (effect as KeyframeEffect).getKeyframes().flatMap(Object.keys);
          return [...new Set(names)]
            .filter((name) => !skip.includes(name))
            .map((name) => `${card}${pseudoElement ?? ""} ${name}`);
        }),
    );
    expect(moved.length).toBeGreaterThan(30);
    expect(moved.filter((name) => !/ (transform|translate|opacity)$/.test(name))).toEqual([]);
    // Two animations of one property on one element would bring the main thread back.
    expect(new Set(moved).size).toBe(moved.length);
  });

  test("a link to a section arrives while the page still glides", async ({ page }) => {
    await page.goto("/privacy");
    await page.getByRole("banner").getByRole("link", { name: "AskMyStuff" }).click();
    await page.waitForURL("**/");
    await page.waitForTimeout(1500); // the effects load after the page
    for (let step = 0; step < 5; step++) await page.mouse.wheel(0, 300);
    await page.waitForTimeout(80);
    await page.getByRole("banner").getByRole("link", { name: "Questions" }).click();
    const top = () =>
      page.locator("#questions").evaluate((section) => section.getBoundingClientRect().top);
    await expect.poll(top, { timeout: 8000 }).toBeCloseTo(80, -1);
  });

  test("the cursor inks the name at the bottom in many colors, and the ink dries", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/privacy");
    const name = page.getByTestId("wordmark");
    /** How many of the five pens can be seen in the letters. */
    const pens = () =>
      name.evaluate((canvas: HTMLCanvasElement) => {
        const style = getComputedStyle(canvas);
        const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
        const seen = new Map<string, number>();
        for (let i = 0; i < data.length; i += 4) {
          const color = `${data[i]},${data[i + 1]},${data[i + 2]}`;
          seen.set(color, (seen.get(color) ?? 0) + 1);
        }
        return ["yellow", "coral", "mint", "peach", "blue"].filter((pen) => {
          const hex = parseInt(style.getPropertyValue(`--pen-${pen}`).trim().slice(1), 16);
          return (seen.get([hex >> 16, (hex >> 8) & 255, hex & 255].join()) ?? 0) > 200;
        }).length;
      });
    await name.scrollIntoViewIfNeeded();
    await expect.poll(pens).toBeGreaterThan(2); // the stroke that is drawn by itself
    await expect.poll(pens, { timeout: 8000 }).toBe(0);
    const box = (await name.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.05, box.y + box.height * 0.65);
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.65, { steps: 12 });
    await expect.poll(pens).toBeGreaterThan(2);
    await expect.poll(pens, { timeout: 8000 }).toBe(0);
    // It is the end of the page: nothing comes after it.
    const below = await name.evaluate(
      (canvas) =>
        document.documentElement.scrollHeight - scrollY - canvas.getBoundingClientRect().bottom,
    );
    expect(Math.abs(below)).toBeLessThan(1);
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

test("a line and the tab icon show how far down the landing page is", async ({ page }) => {
  await page.goto("/");
  const line = page.getByTestId("scroll-line");
  const part = () =>
    line.evaluate((element) => parseFloat(getComputedStyle(element).getPropertyValue("--part")));
  const icon = () => page.locator('link[rel="icon"]').getAttribute("href");
  const scrollTo = (share: number) =>
    page.evaluate((to) => {
      const { scrollHeight, clientHeight } = document.documentElement;
      window.scrollTo({ top: (scrollHeight - clientHeight) * to, behavior: "instant" });
    }, share);
  const original = await icon();
  expect(await part()).toBe(0);

  await scrollTo(0.5);
  await expect.poll(part).toBeCloseTo(50, 0);
  const half = await icon();
  expect(half).toContain("data:image/svg+xml");
  await scrollTo(1);
  await expect.poll(part).toBeCloseTo(100, 0);
  expect(await icon()).not.toBe(half);

  // Another page has no line and the normal icon.
  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
  await page.waitForURL("**/privacy");
  await expect(line).toHaveCount(0);
  expect(new URL((await icon())!, page.url()).pathname).toBe(
    new URL(original!, page.url()).pathname,
  );
});

test("a bar shows that the next page is loading", async ({ page }) => {
  await page.goto("/privacy");
  const bar = page.getByTestId("page-progress");
  await bar.evaluate((element) => {
    const states: string[] = [];
    Object.assign(window, { states });
    new MutationObserver(() => states.push((element as HTMLElement).dataset.state!)).observe(
      element,
      { attributeFilter: ["data-state"] },
    );
  });
  const states = () => page.evaluate(() => (window as unknown as { states: string[] }).states);
  await page.getByRole("contentinfo").getByRole("link", { name: "Terms" }).click();
  await page.waitForURL("**/terms");
  await expect.poll(states).toEqual(["loading", "done"]);
  await expect(bar).toHaveText("100%");
  await page.goBack();
  await expect.poll(states).toEqual(["loading", "done", "loading", "done"]);
});

test.describe("the 404 page", () => {
  test("has a game for the keyboard", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const answer = await page.goto("/no/such/page");
    expect(answer!.status()).toBe(404);
    await expect(page).toHaveTitle("Page not found | AskMyStuff");
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).not.toHaveCount(0);
    const game = page.getByTestId("page-run");
    // The game listens once its own file has loaded.
    await expect(async () => {
      await page.keyboard.press("Space");
      await expect(game).not.toHaveAttribute("data-state", "ready", { timeout: 1000 });
    }).toPass();
    // Without another jump it runs into the first eraser.
    await expect(game).toHaveAttribute("data-state", "over", { timeout: 15_000 });
    await expect(game).toContainText(/Crumpled at \d+/);
    await page.waitForTimeout(500);
    await page.keyboard.press("ArrowUp");
    await expect(game).toHaveAttribute("data-state", "running");
    expect(errors).toEqual([]);

    // A focused link keeps its own keys.
    await page.getByRole("link", { name: "Go to the start page" }).press("Enter");
    await page.waitForURL("/");
  });

  test.describe("on a phone", () => {
    test.use({ hasTouch: true, viewport: { width: 375, height: 800 } });
    test("has a game for fingers", async ({ page }) => {
      await page.goto("/no/such/page");
      const game = page.getByTestId("page-run");
      await expect(async () => {
        // The button is gone once a tap has worked, even if that shows only later.
        if ((await game.getAttribute("data-state")) === "ready")
          await game.getByRole("button", { name: "Play" }).tap({ timeout: 2000 });
        await expect(game).not.toHaveAttribute("data-state", "ready", { timeout: 1000 });
      }).toPass();
      await expect(game).toHaveAttribute("data-state", "over", { timeout: 15_000 });
      await page.waitForTimeout(500);
      await game.tap({ position: { x: 40, y: 100 } });
      await expect(game).toHaveAttribute("data-state", "running");
    });
  });
});

test("search engines find what they need", async ({ page, request }) => {
  for (const path of ["/", "/tour", "/docs/own-domain", "/privacy", "/terms"]) {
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
  expect(sitemap.match(/<loc>/g)).toHaveLength(9);
  await page.goto("/forgot-password");
  await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(1);
});

test("image search finds the pictures of the app", async ({ page, request }) => {
  // As a search engine reads the page: only the HTML, without scripts.
  const html = await (await request.get("/tour")).text();
  const images = [...html.matchAll(/<img [^>]*>/g)].map(([tag]) => ({
    src: tag.match(/ src="([^"]*)"/)![1],
    alt: tag.match(/ alt="([^"]*)"/)![1],
  }));
  expect(images.length).toBeGreaterThan(12);
  expect(html).toContain("max-image-preview:large");
  expect(new Set(images.map((image) => image.alt)).size).toBe(images.length);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  for (const { src, alt } of images) {
    expect(src).toMatch(/^\/pictures\/[a-z-]+\.webp$/);
    expect(alt).toMatch(/^AskMyStuff: ./);
    expect(sitemap).toContain(`${src}</image:loc>`);
    const file = await request.get(src);
    expect([file.status(), file.headers()["content-type"]], src).toEqual([200, "image/webp"]);
  }

  await page.goto("/tour");
  for (const image of await page.locator("article img").all()) {
    await image.scrollIntoViewIfNeeded();
    // The size in the page is the size of the file, so nothing moves while it loads.
    await expect
      .poll(() =>
        image.evaluate((node: HTMLImageElement) => [node.naturalWidth, node.naturalHeight]),
      )
      .toEqual([
        Number(await image.getAttribute("width")),
        Number(await image.getAttribute("height")),
      ]);
  }

  await page.goto("/");
  await page.getByRole("link", { name: "See all pictures" }).click();
  await page.waitForURL("/tour");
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
  const { hostname } = new URL(page.url());
  await context.addCookies([{ name: "NEXT_LOCALE", value: "ja", domain: hostname, path: "/" }]);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  await context.clearCookies({ name: "NEXT_LOCALE" });
  await page.goto("/privacy");
  // It comes back by itself.
  await context.setOffline(false);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What happens to your files", {
    timeout: 15_000,
  });
});
