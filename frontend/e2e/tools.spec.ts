import { expect, test } from "@playwright/test";
import { expectAccessible, signUp } from "./helpers";

test("two files are compared, a source opens the file, and the next question is offered", async ({
  page,
  context,
}) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  await page.goto("/app/files");
  await page
    .locator("input[type=file]")
    .setInputFiles([
      "public/samples/rental-agreement.pdf",
      "public/samples/fernhill-api-handbook.md",
    ]);
  await expect(page.getByText("Ready", { exact: true })).toHaveCount(2, { timeout: 30_000 });

  await page.goto("/app");
  await page.getByRole("button", { name: "Compare two files" }).click();
  const compare = page.getByRole("dialog", { name: "Compare two files" });
  await compare.getByLabel("First file").selectOption({ label: "rental-agreement.pdf" });
  await compare.getByLabel("Second file").selectOption({ label: "rental-agreement.pdf" });
  await expect(compare.getByRole("button", { name: "Compare" })).toBeDisabled();
  await expectAccessible(page);
  await compare.getByLabel("Second file").selectOption({ label: "fernhill-api-handbook.md" });
  await compare.getByLabel("Topic").fill("limits");
  await compare.getByRole("button", { name: "Compare" }).click();
  const sources = page.getByRole("list", { name: "Sources" });
  await expect(sources).toContainText("rental-agreement.pdf", { timeout: 30_000 });
  await expect(sources).toContainText("fernhill-api-handbook.md");

  await sources
    .getByRole("button", { name: /rental-agreement.pdf/ })
    .first()
    .click();
  const link = page.getByRole("link", { name: /Open the original at page \d/ });
  await expect(link).toHaveAttribute("href", /\/file#page=\d$/);
  const file = await context.request.get(
    new URL((await link.getAttribute("href"))!, page.url()).href,
  );
  expect(file.headers()["content-type"]).toBe("application/pdf");
  await page.getByRole("button", { name: "Close source" }).click();

  const next = page.getByRole("region", { name: "Ask next" }).getByRole("button");
  await expect(next).toHaveCount(3);
  await expectAccessible(page);
  const question = await next.first().innerText();
  await next.first().click();
  await expect(page.locator(".sent").last()).toHaveText(question);
  await expect(page.getByRole("article")).toHaveCount(2);
});

test("a web page is added from its address", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  await page.goto("/app/files");
  await page.getByRole("button", { name: "Add a web page" }).click();
  const address = page.getByLabel("Address of the page");
  await address.fill("http://localhost/admin");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Only public web pages can be added.")).toBeVisible();
  await expectAccessible(page);
  await page.route("**/api/v1/documents/from-url", (route) => {
    expect(route.request().postDataJSON().url).toBe("https://example.org/rules");
    return route.fulfill({ status: 202, json: { id: "1", name: "Rules.md" } });
  });
  await address.fill("https://example.org/rules");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Page added")).toBeVisible();
  await expect(address).toHaveCount(0);
});

test("a spoken question is written into the box and not sent", async ({ page }) => {
  await page.addInitScript(() => {
    class Fake {
      lang = "";
      onresult?: (event: unknown) => void;
      onend?: () => void;
      start() {
        Object.assign(window, { heardIn: this.lang });
        setTimeout(() => this.onresult?.({ results: [[{ transcript: "late fee" }]] }), 50);
      }
      stop() {
        this.onend?.();
      }
      abort() {}
    }
    Object.assign(window, { SpeechRecognition: Fake });
  });
  await signUp(page);
  await page.getByRole("button", { name: "Add your first file" }).click();
  await page.locator("input[type=file]").setInputFiles("public/samples/rental-agreement.pdf");
  await page.getByRole("button", { name: "Start asking" }).click({ timeout: 30_000 });
  await page.waitForURL("**/app");
  await page.goto("/app/settings");
  await page.getByLabel("Language you speak").selectOption("gu-IN");
  await page.goto("/app");
  await page.getByLabel("Your question").fill("How much is the");
  await page.getByRole("button", { name: "Use the microphone" }).click();
  await expect(page.getByLabel("Your question")).toHaveValue("How much is the late fee");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Stop the microphone" }).click();
  await expect(page.getByRole("button", { name: "Use the microphone" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { heardIn: string }).heardIn)).toBe(
    "gu-IN",
  );
  expect(page.url()).toMatch(/\/app$/);
});
