import { expect, type Page, test } from "@playwright/test";
import { expectAccessible, signUp } from "./helpers";

async function start(page: Page) {
  await signUp(page);
  await page.getByRole("button", { name: "Add your first file" }).click();
  await page.locator("input[type=file]").setInputFiles("public/samples/rental-agreement.pdf");
  await page.getByRole("button", { name: "Start asking" }).click({ timeout: 30_000 });
  await page.waitForURL("**/app");
}

test("someone chooses how long the answers are", async ({ page }) => {
  await start(page);
  const box = page.getByLabel("Your question");
  await page.getByRole("button", { name: "Answer length: Normal" }).click();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/length.png` });
  await page.getByRole("menuitemradio", { name: /Short/ }).click();
  const chosen = page.getByRole("button", { name: "Answer length: Short" });
  await expect(chosen).toBeVisible();

  const asked = page.waitForRequest((request) => request.url().endsWith("/api/v1/chat"));
  await box.fill("What does the agreement say about the deposit?");
  await box.press("Enter");
  expect((await asked).postDataJSON().length).toBe("short");
  await expect(page.getByRole("button", { name: "Copy answer" })).toBeVisible();
  await page.reload();
  await expect(chosen).toBeVisible(); // kept in this browser
  await expectAccessible(page);

  // The question box keeps all its buttons in one row on a phone.
  await page.setViewportSize({ width: 375, height: 740 });
  const add = await page.getByRole("button", { name: "Add files" }).boundingBox();
  const send = await page.getByRole("button", { name: "Send question" }).boundingBox();
  expect(Math.abs(add!.y - send!.y)).toBeLessThan(4);
  expect(send!.x + send!.width).toBeLessThan(375);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/length-phone.png` });
});

test("the last question can be changed, and its answer is replaced", async ({ page }) => {
  await start(page);
  const box = page.getByRole("textbox", { name: "Your question", exact: true });
  const again = page.getByRole("button", { name: "Answer again" });
  await box.fill("How much is the late fee?");
  await box.press("Enter");
  await expect(again).toBeVisible();
  await box.fill("Can I keep a dog?");
  await box.press("Enter");
  const answers = page.getByRole("article");
  await expect(answers).toHaveCount(2);
  await expect(again).toBeVisible();

  // Only the last question has the button. Escape leaves everything as it was.
  const edit = page.getByRole("button", { name: "Edit question" });
  await expect(edit).toHaveCount(1);
  if (process.env.SHOT) {
    await page.locator(".sent").last().hover();
    await page.screenshot({ path: `${process.env.SHOT}/edit-hover.png` });
  }
  await edit.click();
  const question = page.getByLabel("Change your question");
  await expect(question).toHaveValue("Can I keep a dog?");
  await expect(question).toBeFocused();
  await expectAccessible(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/edit-open.png` });
  await question.press("Escape");
  await expect(edit).toBeFocused();

  // A refused change puts the old answer back and keeps the new words.
  await page.route("**/api/v1/chat", (route) =>
    route.fulfill({
      status: 429,
      json: { error: { code: "rate_limited", message: "Slow down." } },
    }),
  );
  await edit.click();
  await question.fill("How many days does the landlord have to return the deposit?");
  await question.press("Enter");
  await expect(page.getByText("Slow down.")).toBeVisible();
  await expect(question).toHaveValue("How many days does the landlord have to return the deposit?");
  await expect(answers).toHaveCount(2);
  await expect(box).toHaveValue("");
  await page.unroute("**/api/v1/chat");

  const asked = page.waitForRequest((request) => request.url().endsWith("/api/v1/chat"));
  await page.getByRole("button", { name: "Ask again" }).click();
  expect((await asked).postDataJSON()).toMatchObject({
    trigger: "edit-message",
    text: "How many days does the landlord have to return the deposit?",
    before: "Can I keep a dog?",
  });
  await expect(answers.last()).toContainText("21 days");
  await expect(answers).toHaveCount(2);
  await expect(page.locator(".sent")).toHaveText([
    "How much is the late fee?",
    "How many days does the landlord have to return the deposit?",
  ]);
  await page.reload();
  await expect(answers.last()).toContainText("21 days");
  await expect(page.getByText("Can I keep a dog?")).toHaveCount(0);

  await page.setViewportSize({ width: 375, height: 740 });
  await edit.click();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/edit-phone.png` });
});

test("a sum shows its numbers, where they stand and the total", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Add your first file" }).click();
  const bills = ["Invoice March: 1,200.50", "Invoice April: 1,350.25", "Invoice May: 999.99"];
  await page.locator("input[type=file]").setInputFiles({
    name: "bills.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(bills.join("\n\n")),
  });
  await page.getByRole("button", { name: "Start asking" }).click({ timeout: 30_000 });
  await page.waitForURL("**/app");
  const box = page.getByLabel("Your question");
  await box.fill("How much are the invoices in total?");
  await box.press("Enter");
  const sheet = page.getByRole("table", { name: "Calculation" });
  await expect(sheet.getByRole("row", { name: "Total" })).toContainText("3,550.74");
  await expect(sheet.getByRole("row", { name: "Invoice March" })).toContainText("1,200.50");
  await page.reload();
  await expect(sheet.getByRole("row", { name: "Total" })).toContainText("3,550.74");
  await expectAccessible(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/calc.png` });
  await sheet
    .getByRole("button", { name: /^Source 1/ })
    .first()
    .click();
  await expect(page.locator("mark").first()).toContainText("Invoice March: 1,200.50");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 375, height: 740 });
  await page.reload();
  await expect(sheet).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/calc-phone.png` });
});

test("a diagram is drawn from the files, and a file can be downloaded", async ({ page }) => {
  await start(page);
  const box = page.getByLabel("Your question");
  await box.fill("Draw a diagram of the rent rules");
  await box.press("Enter");
  const diagram = page.getByRole("img", { name: "Diagram" });
  await expect(diagram).toContainText("4. Deposit", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Answer again" })).toBeVisible();
  await expectAccessible(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/diagram.png` });
  let download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download as a picture" }).click();
  expect((await download).suggestedFilename()).toBe("diagram.png");
  if (process.env.SHOT) await (await download).saveAs(`${process.env.SHOT}/diagram-file.png`);
  await page.getByRole("button", { name: "Show it larger" }).click();
  await expect(page.getByRole("dialog", { name: "Diagram" })).toContainText("4. Deposit");
  await page.keyboard.press("Escape");

  await box.fill("Make a PDF of the rent rules");
  await box.press("Enter");
  const made = page.getByRole("list", { name: "Files made for you" });
  await expect(made).toContainText("Notes on rental-agreement.pdf");
  download = page.waitForEvent("download");
  await made.getByRole("link", { name: "Download Notes on rental-agreement.pdf" }).click();
  expect((await download).suggestedFilename()).toBe("Notes on rental-agreement.pdf");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(diagram).toContainText("4. Deposit");
  await expectAccessible(page);
  if (process.env.SHOT) {
    await page.screenshot({ path: `${process.env.SHOT}/diagram-dark.png` });
    await diagram.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOT}/diagram-dark2.png` });
  }
});
