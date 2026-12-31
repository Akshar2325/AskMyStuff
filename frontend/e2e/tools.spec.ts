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
