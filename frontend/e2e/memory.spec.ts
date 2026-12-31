import { expect, type Page, test } from "@playwright/test";
import { expectAccessible, signUp } from "./helpers";

async function ask(page: Page, question: string) {
  const box = page.getByLabel("Your question");
  await box.fill(question);
  await box.press("Enter");
  await expect(page.getByRole("button", { name: "Answer again" })).toBeVisible({ timeout: 30_000 });
}

test("a note of the AI shows under its answer, and can be edited and undone", async ({ page }) => {
  const email = await signUp(page);
  await page.getByRole("button", { name: "Add your first file" }).click();
  await page.locator("input[type=file]").setInputFiles("public/samples/rental-agreement.pdf");
  await page.getByRole("button", { name: "Start asking" }).click({ timeout: 30_000 });

  await ask(page, "How much is the late fee?");
  const note = "How much is the late fee? (rental-agreement.pdf)";
  const updated = page.getByRole("button", { name: "Memory updated" });
  await updated.click();
  await expect(page.getByText(note)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: `Edit: ${note}` }).click();
  await page.getByLabel("Edit memory").fill("The lease of my flat");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Edited since then")).toBeVisible();
  // Edited by the person, so the AI cannot take it back.
  await expect(page.getByRole("button", { name: /^Undo/ })).toHaveCount(0);

  await ask(page, "Remember that I like short answers");
  await expect(updated).toHaveCount(2);
  await updated.last().click();
  await page.getByRole("button", { name: "Undo: I like short answers" }).click();
  await expect(page.getByText("Undone")).toBeVisible();
  // Still so after loading the chat again.
  await page.reload();
  await updated.last().click();
  await expect(page.getByText("Undone")).toBeVisible();

  await page.getByRole("link", { name: "Open Memory" }).click();
  await page.waitForURL("**/app/memory");
  await expect(page.getByText(`your email (${email})`)).toBeVisible();
  const work = page.getByRole("region", { name: "What you worked on" });
  await expect(work.getByText("The lease of my flat")).toBeVisible();
  await expect(work.getByText(/^Written by you/)).toBeVisible();
  await expect(work.getByText("1 of 30")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "About you" }).getByText("Nothing saved"),
  ).toBeVisible();

  const auto = page.getByRole("switch", { name: "Let the AI add notes by itself" });
  await auto.click();
  await expect(page.getByText("The AI saves something only when you ask for it")).toBeVisible();
  await page.getByRole("switch", { name: "Use memory in chats" }).click();
  await expect(auto).toBeDisabled();
  await expect(page.getByText("does not get your name or your email")).toBeVisible();
  await page.getByRole("button", { name: "Delete all" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete all" }).click();
  await expect(page.getByText("No notes yet.")).toBeVisible();
});
