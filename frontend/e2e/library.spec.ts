import { expect, test } from "@playwright/test";
import { expectAccessible, signUp } from "./helpers";

test("chats can be searched, renamed, pinned and exported", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Add your first file" }).click();
  await page.locator("input[type=file]").setInputFiles("public/samples/rental-agreement.pdf");
  await page.getByRole("button", { name: "Start asking" }).click({ timeout: 30_000 });
  await page.waitForURL("**/app");
  await page.getByLabel("Your question").fill("How much is the late fee?");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Copy answer" })).toBeVisible({ timeout: 30_000 });
  const chat = page.url();

  const sidebar = page.locator("#app-sidebar");
  await sidebar.getByRole("button", { name: "Options for How much is the late fee?" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Rent questions");
  await page.getByRole("button", { name: "Rename" }).click();
  await expect(sidebar.getByRole("link", { name: "Rent questions" })).toBeVisible();
  await expect(page.getByRole("main").getByText("Rent questions").first()).toBeVisible();
  await sidebar.getByRole("button", { name: "Options for Rent questions" }).click();
  await page.getByRole("menuitem", { name: "Pin" }).click();
  await expect(sidebar.getByRole("heading", { name: "Pinned" })).toBeVisible();
  await expectAccessible(page);

  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("menuitem", { name: "Markdown file" }).click();
  expect((await saved).suggestedFilename()).toBe("Rent questions.md");

  // On paper there is only the chat, all of it, in light.
  await page.evaluate(() => {
    window.print = () => Object.assign(window, { printed: document.documentElement.dataset.theme });
  });
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("menuitem", { name: "Save as PDF or print" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { printed?: string }).printed))
    .toBe("light");
  await page.emulateMedia({ media: "print" });
  await expect(sidebar).toBeHidden();
  await expect(page.getByLabel("Your question")).toBeHidden();
  await expect(page.getByRole("article")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Rent questions");
  await page.emulateMedia({ media: "screen" });

  await page.goto("/app/files");
  await page.getByRole("heading", { name: "Files", level: 1 }).waitFor();
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog", { name: "Search chats" });
  await search.getByLabel("Words to find").fill("five days late");
  await expect(search.locator("mark")).toHaveText("five days late");
  await expectAccessible(page);
  await search.getByLabel("Words to find").fill("nothing has this");
  await expect(search.getByText("No chat has these words")).toBeVisible();
  await search.getByLabel("Words to find").fill("RENT quest");
  await expect(search.getByText("1 chat", { exact: true })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.waitForURL(chat);
});
