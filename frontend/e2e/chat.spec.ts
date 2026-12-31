import { expect, test } from "@playwright/test";
import { expectAccessible, signUp } from "./helpers";

test("an answer survives a connection that breaks in the middle", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Add your first file" }).click();
  await page.locator("input[type=file]").setInputFiles("public/samples/rental-agreement.pdf");
  await page.getByRole("button", { name: "Start asking" }).click({ timeout: 30_000 });

  // The server writes the whole answer, but the browser gets only the start of it.
  await page.route("**/api/v1/chat", async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    await route.fulfill({ response, body: body.slice(0, body.indexOf('"text-delta"') + 400) });
  });
  const again = page.waitForRequest("**/api/v1/chat/*/stream");
  const asked = page.getByRole("log").locator(".sent");
  const box = page.getByLabel("Your question");
  await box.fill("When will I get my deposit back?");
  await box.press("Enter");
  await again;
  // This button appears once the answer is complete.
  await expect(page.getByRole("button", { name: "Answer again" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("21 days");
  await expect(asked).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);

  // Asking again and being refused keeps the question, because the server has it.
  await page.unroute("**/api/v1/chat");
  await page.route("**/api/v1/chat", (route) =>
    route.fulfill({
      status: 429,
      json: { error: { code: "rate_limited", message: "Slow down." } },
    }),
  );
  await page.getByRole("button", { name: "Answer again" }).click();
  await expect(page.getByText("Slow down.")).toBeVisible();
  await expect(asked).toHaveCount(1);
  await expect(box).toHaveValue("");
  await page.unroute("**/api/v1/chat");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("article")).toContainText("21 days", { timeout: 30_000 });
});

test("the sidebar closes and opens with a key or a button", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  await page.goto("/app/memory");
  const files = page.locator("#app-sidebar").getByRole("link", { name: "Files", exact: true });
  await expect(files).toBeVisible();

  // It works while typing too.
  const created = await page.request.post("/api/v1/threads", { data: { title: "Rent questions" } });
  expect(created.status()).toBe(201);
  await page.reload();
  await page.getByLabel("Something to remember").focus();
  await page.keyboard.press("Control+b");
  const separator = page.getByRole("separator", { name: "Resize sidebar" });
  await expect(separator).toHaveCount(0);
  await expectAccessible(page);

  // The small bar that stays has everything to get around.
  const bar = page.locator("#app-sidebar");
  await bar.getByRole("button", { name: "Recent chats" }).click();
  await page.getByRole("menuitem", { name: "Rent questions" }).click();
  await page.waitForURL("**/app/chat/**");
  await bar.getByRole("link", { name: "New chat" }).click();
  await page.waitForURL("**/app");
  await bar.getByRole("button", { name: "Account of Test Person" }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await page.waitForURL("**/app/settings");
  await page.reload();
  const toggle = page.getByRole("button", { name: "Open sidebar" });
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(separator).toBeVisible();
  await expect(files).toBeVisible();
  await expect(page.getByRole("button", { name: "Close sidebar" })).toBeFocused();

  await page.setViewportSize({ width: 375, height: 800 });
  const menu = page.getByRole("dialog", { name: "Menu" });
  await page.keyboard.press("Control+b");
  await expect(menu.getByRole("link", { name: "Files", exact: true })).toBeVisible();
  await page.keyboard.press("Control+b");
  await expect(menu).toHaveCount(0);
});

test("an answer that was stopped says so after a reload, and can be asked again", async ({
  page,
}) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  const thread = await (
    await page.request.post("/api/v1/threads", { data: { title: "Stopped" } })
  ).json();
  const failed = {
    type: "data-failed",
    data: { message: "This answer took too long. Try again." },
  };
  await page.route(`**/api/v1/threads/${thread.id}`, (route) =>
    route.fulfill({
      json: {
        ...thread,
        messages: [
          { id: "1", role: "user", parts: [{ type: "text", text: "Hello" }] },
          { id: "2", role: "assistant", parts: [failed] },
        ],
      },
    }),
  );
  await page.goto(`/app/chat/${thread.id}`);
  await expect(page.getByRole("alert").getByText("This answer took too long.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(1);
  await expectAccessible(page);
});
