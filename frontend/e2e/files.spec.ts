import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, signUp } from "./helpers";

async function upload(page: Page, ...files: string[]) {
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  await page.goto("/app/files");
  await page.locator("input[type=file]").setInputFiles(files);
  await expect(page.getByText("Ready", { exact: true })).toHaveCount(files.length, {
    timeout: 30_000,
  });
}

async function ask(page: Page, question: string) {
  await page.goto("/app");
  await page.getByLabel("Your question").fill(question);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("list", { name: "Sources", exact: true })).toBeVisible({
    timeout: 30_000,
  });
}

test("a total over a sheet uses every row, and its source is a table", async ({ page }) => {
  await upload(page, "e2e/files/rents.xlsx");
  await page.getByRole("link", { name: "rents.xlsx" }).click();
  await expect(page.getByRole("heading", { name: "Sheets" })).toBeVisible();
  await expect(page.getByText("Building", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download the original" })).toBeVisible();
  await expectAccessible(page);

  await ask(page, "What is the total rent?");
  const answer = page.getByRole("article");
  await expect(answer).toContainText("₹4,89,759.75, from 40 rows");
  await answer.getByRole("button", { name: /^Source 1: rents.xlsx, Rent, Rows 4 to/ }).click();
  const panel = page.getByLabel("Source", { exact: true });
  await expect(panel.getByRole("columnheader", { name: "Tenant" })).toBeVisible();
  await expect(panel.getByRole("row", { name: /^4 Meera Shah/ })).toBeVisible();
  await expect(panel.getByText("The answer uses these rows as a whole.")).toBeVisible();
  await panel.getByRole("button", { name: "Next source" }).click();
  // The second group ends with the line that has the total, and that is not counted again.
  await expect(panel.getByRole("row", { name: /^44 Total/ })).toBeVisible();
  await expect(panel.getByRole("row", { name: /^44 Total/ })).not.toHaveAttribute("aria-current");
  await expectAccessible(page);

  await ask(page, "What is the highest rent?");
  await page
    .getByRole("article")
    .getByRole("button", { name: /^Source 1/ })
    .first()
    .click();
  await expect(panel.getByText("The answer uses the marked row.")).toBeVisible();
  await expect(panel.locator("tr[aria-current]")).toContainText("Aiko Mori");
  await expect(panel.locator("tr[aria-current]")).toBeInViewport();
});

test("a picture in a PDF comes with the answer, opens large, and leads to its source", async ({
  page,
}) => {
  await upload(page, "e2e/files/boiler.pdf");
  await page.getByRole("link", { name: "boiler.pdf" }).click();
  await expect(page.getByRole("heading", { name: "Pictures and diagrams" })).toBeVisible();
  const caption = "Figure 1: The red valve under the boiler";
  await expect(page.getByRole("button", { name: `Show larger: ${caption}` })).toBeVisible({
    timeout: 20_000,
  });
  await expectAccessible(page);

  await ask(page, "Where is the red valve?");
  const pictures = page.getByRole("list", { name: "Pictures from the sources" });
  await pictures.getByRole("button", { name: `Show larger: ${caption}` }).click();
  const large = page.getByRole("dialog", { name: caption });
  const image = large.getByRole("img", { name: caption });
  await expect
    .poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(300);
  await expect(large.getByRole("link", { name: "Download picture" })).toHaveAttribute(
    "download",
    /\.webp$/,
  );
  await expectAccessible(page);
  await large.getByRole("button", { name: "Open the source" }).click();
  await expect(large).toBeHidden();
  const panel = page.getByLabel("Source", { exact: true });
  await expect(panel.getByRole("img", { name: caption })).toBeVisible();
  await expect(panel.locator("mark")).toContainText("The red valve");
  await expectAccessible(page);
});

test("a diagram in a note is drawn, and a photo without an AI says why", async ({ page }) => {
  await upload(page);
  await page.locator("input[type=file]").setInputFiles([
    {
      name: "payments.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(
        "# Payments\n\nHow it goes.\n\n```mermaid\nflowchart LR\n  A --> B\n```\n",
      ),
    },
    {
      name: "icon.png",
      mimeType: "image/png",
      buffer: readFileSync("public/icons/icon-512.png"),
    },
  ]);
  await expect(page.getByText("Reading photos needs a Gemini API key.")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("link", { name: "payments.md" }).click();
  await page.getByRole("button", { name: "Show larger: Payments" }).click();
  const drawn = page
    .getByRole("dialog", { name: "Payments" })
    .getByRole("img", { name: "Diagram" });
  await expect(drawn).toContainText("A");
});
