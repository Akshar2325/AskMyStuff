import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const password = "long-enough-pass";

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((node) => node.target).join(" | ")}`),
  ).toEqual([]);
}

async function signUp(page: Page) {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill("Test Person");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/onboarding");
  return email;
}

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
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Edit: I prefer short answers" }).click();
  await page.getByLabel("Edit memory").fill("I prefer long answers");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("switch").click();
  await expect(page.getByText("Nothing is saved or used while this is off")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Delete: I prefer long answers" }).click();
  await expect(page.getByText("Nothing saved yet.")).toBeVisible();
});

for (const path of ["/", "/sign-in", "/forgot-password", "/privacy", "/terms"]) {
  test(`${path} is accessible and fits a phone`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectAccessible(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
