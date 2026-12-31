import { expect, test } from "@playwright/test";

import { expectAccessible, password, signUp } from "./helpers";

test("the public header links signed-in people to the app by name", async ({ page }) => {
  const header = page.getByRole("banner");
  await page.goto("/privacy");
  await expect(header.getByRole("link", { name: "Create account" })).toBeVisible();
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  await page.goto("/privacy");
  await expect(header.getByRole("link", { name: "Test Person" })).toHaveAttribute("href", "/app");
  await expect(header.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  await expect(header.getByRole("link", { name: "Create account" })).toHaveCount(0);

  await page.setViewportSize({ width: 375, height: 800 });
  await header.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(menu.getByRole("link", { name: "Test Person" })).toBeVisible();
  await menu.getByRole("link", { name: "Test Person" }).click();
  await page.waitForURL("**/app");
});

test("the public header does not wait for a slow API", async ({ page }) => {
  const header = page.getByRole("banner");
  const stall = () => page.route("**/api/v1/account", () => {});
  await stall();
  await page.goto("/privacy");
  await expect(header.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(header.getByRole("link", { name: "Create account" })).toBeVisible();
  await page.unroute("**/api/v1/account");
  await signUp(page);
  await stall();
  await page.goto("/privacy");
  await expect(header.getByRole("link", { name: "Test Person" })).toBeVisible();
  await expect(header.getByRole("link", { name: "Sign in" })).toHaveCount(0);
});

test("upload, ask, check the source, delete the file and sign out", async ({ page }) => {
  const email = await signUp(page);
  await expectAccessible(page);
  await page.getByRole("button", { name: "Add your first file" }).click();
  await page.locator("input[type=file]").setInputFiles("public/samples/rental-agreement.pdf");
  await page.getByRole("button", { name: "Start asking" }).click({ timeout: 30_000 });

  const box = page.getByLabel("Your question");
  await box.fill("When will I get my deposit back?");
  await box.press("Enter");
  const chip = page.getByRole("button", { name: /^Source 1/ }).first();
  await expect(chip).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("article")).toContainText("21 days");
  await chip.click();
  await expect(page.getByLabel("Source", { exact: true }).locator("mark").first()).toContainText(
    "deposit",
  );
  await expectAccessible(page);

  // On a phone, no message may run past the side padding.
  const wide = page.viewportSize()!;
  await page.getByRole("button", { name: "Close source" }).click();
  await page.setViewportSize({ width: 375, height: 800 });
  const right = await page
    .getByRole("article")
    .evaluate((element) => element.getBoundingClientRect().right);
  expect(right).toBeLessThanOrEqual(355);
  await page.setViewportSize(wide);

  await box.fill("What is the capital of France?");
  await box.press("Enter");
  await expect(page.getByText("I couldn't find this in your files.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("I couldn't find this in your files.")).toBeVisible();

  await page.getByRole("link", { name: "Files", exact: true }).click();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Options for rental-agreement.pdf" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete file" }).click();
  await expect(page.getByText("File deleted")).toBeVisible();

  await page.getByRole("button", { name: /Test Person/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL("/");
  await page.goto("/app/files");
  await page.waitForURL("**/sign-in?next=**");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/app/files");
});

test("memory can be added, edited, turned off and removed", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("link", { name: "Memory" }).click();
  await page.getByLabel("Something to remember").fill("I prefer short answers");
  await page.getByLabel("Something to remember").press("Enter");
  await page.getByRole("button", { name: "Edit: I prefer short answers" }).click();
  await page.getByLabel("Edit memory").fill("I prefer long answers");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("switch", { name: "Use memory in chats" }).click();
  await expect(page.getByText("Nothing is saved or used while this is off")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Delete: I prefer long answers" }).click();
  await expect(page.getByText("Nothing saved yet.")).toBeVisible();
});

test("a page that breaks can be loaded again", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  await page.route("**/api/v1/documents", (route) => route.fulfill({ json: { broken: true } }));
  await page.goto("/app/files");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page got crumpled");
  await expectAccessible(page);
  await page.unroute("**/api/v1/documents");
  await page.getByRole("button", { name: "Load it again" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Files");
});
