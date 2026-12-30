import { expect, test } from "@playwright/test";
import { expectAccessible, signUp } from "./helpers";

test("a project chat answers only from the files of the project", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  // One file outside every project.
  await page.goto("/app/files");
  await page.locator("input[type=file]").setInputFiles("public/samples/fernhill-api-handbook.md");
  await expect(page.getByText("Ready", { exact: true })).toBeVisible({ timeout: 30_000 });

  await page.getByRole("button", { name: "New project" }).click();
  await page.getByLabel("Name").fill("Flat move");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForURL("**/app/projects/**");
  await page.locator("input[type=file]").setInputFiles("public/samples/rental-agreement.pdf");
  await expect(page.getByText("Ready", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expectAccessible(page);
  const project = page.url();

  const box = page.getByLabel("Your question");
  await box.fill("How much is the late fee?");
  await box.press("Enter");
  await page.waitForURL("**/app/chat/**");
  await expect(page.getByRole("article")).toContainText("35", { timeout: 30_000 });
  // The next question can be sent once this answer is complete.
  await expect(page.getByRole("button", { name: "Copy answer" })).toBeVisible();
  await box.fill("How many requests per minute does the API allow?");
  await box.press("Enter");
  await expect(page.getByText("I couldn't find this in your files.")).toBeVisible();

  // Moving the other file in makes the same question work.
  await page.goto(project);
  await page.getByRole("button", { name: "Move a file here" }).click();
  await page.getByRole("button", { name: "Move fernhill-api-handbook.md" }).click();
  await expect(page.getByText("File moved here")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByLabel("Your question").fill("How many requests per minute does the API allow?");
  await page.getByLabel("Your question").press("Enter");
  await page.waitForURL("**/app/chat/**");
  await expect(page.getByRole("article")).toContainText("600", { timeout: 30_000 });

  // Deleting the project keeps its files.
  await page.goto(project);
  await page.getByRole("button", { name: "Project options" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete project" }).click();
  await page.waitForURL("**/app");
  await page.goto("/app/files");
  await expect(page.getByRole("link", { name: "rental-agreement.pdf" })).toBeVisible();
});

test("every page of the app is accessible in dark", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  await page.goto("/app/settings");
  await page.getByText("Dark", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  for (const path of ["/app/settings", "/app", "/app/files", "/app/memory"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectAccessible(page);
  }
});
