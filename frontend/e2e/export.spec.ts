import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { expectAccessible, signUp } from "./helpers";

test("everything can be downloaded with one button", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Add your first file" }).click();
  await page.locator("input[type=file]").setInputFiles("public/samples/rental-agreement.pdf");
  await page.getByRole("button", { name: "Start asking" }).click({ timeout: 30_000 });
  await page.waitForURL("**/app");
  await page.goto("/app/settings");
  const button = page.getByRole("button", { name: "Download my data" });
  await expect(page.getByText("One ZIP file, less than 1 MB")).toBeVisible();

  // Held back here, so that the state in between can be seen, also after leaving the page.
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route("**/api/v1/account/export", async (route) => {
    await held;
    await route.continue();
  });
  const saved = page.waitForEvent("download");
  await button.click();
  await expect(page.getByRole("button", { name: "Preparing your download" })).toBeDisabled();
  await page.getByRole("link", { name: "Memory" }).click();
  await page.waitForURL("**/app/memory");
  await page.goBack();
  await expect(page.getByRole("progressbar", { name: "Download of your data" })).toBeVisible();
  await expectAccessible(page);
  letGo();
  const download = await saved;
  expect(download.suggestedFilename()).toMatch(/^askmystuff-\d{4}-\d\d-\d\d\.zip$/);
  const zip = readFileSync(await download.path()).toString("latin1");
  for (const name of ["README.txt", "files/rental-agreement.pdf", "data.json"])
    expect(zip).toContain(name);
  await expect(page.getByText("Your data is saved in your downloads")).toBeVisible();
  await expect(button).toBeEnabled();
});

test("a download that fails says why and saves nothing", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  await page.goto("/app/settings");
  const button = page.getByRole("button", { name: "Download my data" });
  let downloads = 0;
  page.on("download", () => downloads++);

  // The connection was cut, but the bytes that came look like a full answer.
  await page.route("**/api/v1/account/export", (route) =>
    route.fulfill({ contentType: "application/zip", body: "PK\x03\x04 the first half" }),
  );
  await button.click();
  await expect(page.getByText("The download was cut off.")).toBeVisible();

  const busy = "Your data is already being downloaded. Wait until that is done.";
  await page.route("**/api/v1/account/export", (route) =>
    route.fulfill({ status: 409, json: { error: { code: "export_running", message: busy } } }),
  );
  await button.click();
  await expect(page.getByText(busy)).toBeVisible();
  await expect(button).toBeEnabled();
  expect(downloads).toBe(0);
});
