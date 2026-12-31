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
