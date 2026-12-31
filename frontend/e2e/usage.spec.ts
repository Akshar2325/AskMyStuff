import { expect, test } from "@playwright/test";
import { expectAccessible, signUp } from "./helpers";

test("usage is shown, and a bad rating can say why", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Add your first file" }).click();
  await page.locator("input[type=file]").setInputFiles("public/samples/rental-agreement.pdf");
  await page.getByRole("button", { name: "Start asking" }).click({ timeout: 30_000 });
  await page.waitForURL("**/app");
  await page.getByLabel("Your question").fill("How much is the late fee?");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Bad answer" }).click({ timeout: 30_000 });
  await page.getByLabel("What was wrong?").fill("Too short");
  await expectAccessible(page);
  const sent = page.waitForRequest(
    (request) => request.url().endsWith("/feedback") && !!request.postDataJSON().note,
  );
  await page.getByRole("button", { name: "Send", exact: true }).click();
  expect((await sent).postDataJSON()).toMatchObject({ rating: "down", note: "Too short" });
  await expect(page.getByText("Thank you")).toBeVisible();

  await page.goto("/app/settings");
  await expect(page.getByRole("meter", { name: "Questions today" })).toHaveAttribute(
    "aria-valuenow",
    "1",
  );
  await expect(page.getByText(/^1 of 20$/)).toBeVisible();
  await expectAccessible(page);

  await page.route("**/api/v1/usage", async (route) => {
    const usage = await (await route.fetch()).json();
    await route.fulfill({ json: { ...usage, questions: { used: 180, limit: 200 } } });
  });
  await page.goto("/app");
  await expect(page.getByText("180 of 200 questions used today")).toBeVisible();
  await page.goto("/app/feedback");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page isn’t here");
});

test("the owner sees ratings", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  await page.route("**/api/v1/account", async (route) => {
    const account = await (await route.fetch()).json();
    await route.fulfill({ json: { ...account, is_admin: true } });
  });
  const rating = {
    model: "gemini",
    latency_ms: 2100,
    created_at: "2026-12-31T06:00:00+00:00",
    sources: 2,
    steps: 1,
  };
  await page.route("**/api/v1/admin/feedback", (route) =>
    route.fulfill({
      json: {
        models: [{ model: "gemini", up: 3, down: 1, latency_ms: 2100 }],
        ratings: [
          { ...rating, rating: "down", note: "Too short" },
          { ...rating, rating: "up", note: null },
        ],
      },
    }),
  );
  await page.goto("/app");
  await page.getByRole("button", { name: /Test Person/ }).click();
  await page.getByRole("menuitem", { name: "Feedback" }).click();
  await page.waitForURL("**/app/feedback");
  await expect(page.getByText("75% good of 4, 2.1 s on average")).toBeVisible();
  await expect(page.getByText("Too short")).toBeVisible();
  await expectAccessible(page);
});
