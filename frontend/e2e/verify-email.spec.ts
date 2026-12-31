import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, password, signUp } from "./helpers";

// The API under test has no mail server, so it never asks for a check. These answers stand in for it.
const RIGHT = "482913";

async function waitingAccount(page: Page, { signedIn = true, resendIn = 60 } = {}) {
  const state = {
    signedIn,
    due: true,
    onboarded: false,
    email: "ann@example.com",
    resendIn,
    sent: true,
    expired: false,
    codes: [] as string[],
    links: [] as string[],
    emails: [] as string[],
  };
  const account = () => ({
    id: "1",
    email: state.email,
    name: "Ann Lee",
    memory_enabled: true,
    onboarded: state.onboarded,
    has_password: true,
    ai_mode: "offline",
    chat_models: [],
    is_admin: false,
    email_check_due: state.due,
  });
  const check = () => ({
    due: state.due,
    email: state.email,
    resend_in: state.resendIn,
    sent: state.sent,
    expired: state.expired,
  });
  const refusal = (status: number, code: string, message: string) => ({
    status,
    json: { error: { code, message } },
  });
  const signIn = () => {
    state.signedIn = true;
    return { status: 201, json: account() };
  };
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/v1", "");
    const body = () => route.request().postDataJSON();
    if (path === "/auth/options") return route.fulfill({ json: { google: false } });
    if (path === "/auth/sign-up" || path === "/auth/sign-in") return route.fulfill(signIn());
    if (path === "/auth/verify-email/link") state.links.push(body().token);
    if (!state.signedIn) return route.fulfill(refusal(401, "unauthorized", "Sign in to continue."));
    if (path === "/account") {
      if (route.request().method() === "PATCH") state.onboarded = true;
      return route.fulfill({ json: account() });
    }
    if (path === "/auth/verify-email/link") {
      if (body().token !== "good")
        return route.fulfill(refusal(400, "bad_link", "This link does not work anymore."));
      state.due = false;
      return route.fulfill({ status: 204 });
    }
    if (path === "/auth/sign-out") {
      state.signedIn = false;
      return route.fulfill({ status: 204 });
    }
    if (path === "/auth/verify-email/resend" || path === "/auth/verify-email/address") {
      if (path.endsWith("address")) {
        if (body().email === "taken@example.com")
          return route.fulfill(
            refusal(409, "email_taken", "An account with this email already exists."),
          );
        state.email = body().email;
      }
      state.emails.push(state.email);
      state.resendIn = 60;
      state.sent = true;
      state.expired = false;
      return route.fulfill({ json: check() });
    }
    if (path === "/auth/verify-email") {
      if (route.request().method() === "GET") return route.fulfill({ json: check() });
      state.codes.push(body().code);
      if (state.expired)
        return route.fulfill(
          refusal(400, "code_expired", "This code has expired. Send a new one."),
        );
      if (body().code !== RIGHT)
        return route.fulfill(refusal(400, "wrong_code", "That code is not right."));
      state.due = false;
      return route.fulfill({ status: 204 });
    }
    if (state.due)
      return route.fulfill(refusal(403, "verify_email", "Verify your email to continue."));
    return route.fulfill({ json: [] });
  });
  return state;
}

const box = (page: Page) => page.getByLabel("Your code");

test("a new account enters its code and goes on", async ({ page }) => {
  const state = await waitingAccount(page, { signedIn: false });
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill("Ann Lee");
  await page.getByLabel("Email").fill("ann@example.com");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/verify-email");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check your email");
  await expect(page.getByText("ann@example.com")).toBeVisible();
  await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(1);
  await expectAccessible(page);

  // The field has the focus, and the last figure sends the form.
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveAttribute("autocomplete", "one-time-code");
  await expect(box(page)).toHaveAttribute("inputmode", "numeric");
  await page.keyboard.type("12a3 456");
  await expect(page.getByRole("alert").filter({ hasText: "not right" })).toBeVisible();
  await expect(box(page)).toHaveValue("");
  await expect(box(page)).toBeFocused();
  await expectAccessible(page);

  await page.keyboard.type(RIGHT);
  await page.waitForURL("**/onboarding");
  expect(state.codes).toEqual(["123456", RIGHT]);
});

test("a code can be pasted with a space in it", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const state = await waitingAccount(page);
  await page.goto("/verify-email");
  await page.evaluate(() => navigator.clipboard.writeText(" 482 913\n"));
  await box(page).press("ControlOrMeta+v");
  await page.waitForURL("**/onboarding");
  expect(state.codes).toEqual([RIGHT]);
});

test("the app leads back here until the check is done", async ({ page }) => {
  const state = await waitingAccount(page);
  for (const path of ["/app", "/app/files", "/onboarding"]) {
    await page.goto(path);
    await page.waitForURL("**/verify-email");
  }
  state.signedIn = false;
  await page.goto("/verify-email");
  await page.waitForURL("**/sign-in");
  await page.getByLabel("Email").fill("ann@example.com");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/verify-email");
  // Verified on the phone: this page notices and moves on.
  await expect(box(page)).toBeVisible();
  state.due = false;
  await page.waitForURL("**/onboarding", { timeout: 15_000 });
});

test("a new code can be sent after a minute", async ({ page }) => {
  const state = await waitingAccount(page, { resendIn: 3 });
  state.expired = true;
  await page.goto("/verify-email");
  await expect(page.getByText("does not work anymore")).toBeVisible();
  const send = page.getByRole("button", { name: /^Send a new code/ });
  await expect(send).toBeDisabled();
  await expect(send).toHaveText(/in [123] s$/);
  await box(page).fill("111111");
  await expect(page.getByRole("alert").filter({ hasText: "expired" })).toBeVisible();
  await expect(send).toHaveText("Send a new code");
  await send.click();
  await expect(page.getByText("A new code is on its way")).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "expired" })).toHaveCount(0);
  await expect(send).toBeDisabled();
  await expect(send).toHaveText(/in (60|5\d) s$/);
  expect(state.emails).toEqual(["ann@example.com"]);
});

test("an account without a code learns when it can have one", async ({ page }) => {
  const state = await waitingAccount(page, { resendIn: 2390 });
  Object.assign(state, { sent: false, expired: true });
  await page.goto("/verify-email");
  await expect(page.getByText("No code went to ann@example.com this time")).toBeVisible();
  const send = page.getByRole("button", { name: /^Send a new code/ });
  await expect(send).toHaveText("Send a new code in 40 minutes");
  await expect(send).toBeDisabled();
  await expect(page.getByText("spam folder")).toHaveCount(0);
  await expectAccessible(page);
  state.resendIn = 0;
  await page.reload();
  // Also what someone sees when too many other emails were being sent just then.
  await expect(page.getByText("No code went to ann@example.com yet")).toBeVisible();
  await send.click();
  await expect(page.getByText("6-digit code to ann@example.com")).toBeVisible();
  await expect(page.getByText("spam folder")).toBeVisible();
});

test("if no email can be sent, the account opens", async ({ page }) => {
  const state = await waitingAccount(page, { resendIn: 0 });
  await page.goto("/verify-email");
  await page.route("**/api/v1/auth/verify-email/resend", (route) => {
    state.due = false;
    return route.fulfill({
      json: { due: false, email: state.email, resend_in: 0, sent: false, expired: true },
    });
  });
  await page.getByRole("button", { name: "Send a new code" }).click();
  await page.waitForURL("**/onboarding");
  await expect(page.getByText("on its way")).toHaveCount(0);
});

test("a wrong address can be changed", async ({ page }) => {
  const state = await waitingAccount(page);
  await page.goto("/verify-email");
  await page.getByRole("button", { name: "Change it" }).click();
  await expect(page.getByLabel("Email")).toHaveValue("ann@example.com");
  await expectAccessible(page);
  await page.getByLabel("Email").fill("taken@example.com");
  await page.getByRole("button", { name: "Send the code" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "already exists" })).toBeVisible();
  await page.getByLabel("Email").fill("anna@example.com");
  await page.getByRole("button", { name: "Send the code" }).click();
  await expect(page.getByText("6-digit code to anna@example.com")).toBeVisible();
  await expect(box(page)).toBeFocused();
  expect(state.emails).toEqual(["anna@example.com"]);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("/");
});

test("the button in the email verifies at once where the account waits", async ({ page }) => {
  const state = await waitingAccount(page);
  await page.goto("/verify-email?token=good");
  await page.waitForURL("**/onboarding");
  expect(state.links).toEqual(["good"]);
});

test("anywhere else the button in the email does nothing", async ({ page }) => {
  // A stranger may have signed up with this address, and its owner presses the button.
  const state = await waitingAccount(page, { signedIn: false });
  await page.goto("/verify-email?token=good");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Type the code instead");
  await expect(page.getByText("only works in the browser where you signed up")).toBeVisible();
  await expect(page.getByRole("button", { name: "Verify my email" })).toHaveCount(0);
  await expectAccessible(page);
  expect(state.links).toEqual([]);
  expect(state.due).toBe(true);

  // The person who signed up but was signed out since gets to the code from here.
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Email").fill("ann@example.com");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/verify-email");
  await expect(box(page)).toBeVisible();
});

test("the button in the email is no use to an account that is verified", async ({ page }) => {
  const state = await waitingAccount(page);
  state.due = false;
  state.onboarded = true;
  await page.goto("/verify-email?token=good");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "This link does not work anymore",
  );
  await expect(page.getByRole("link", { name: "Open AskMyStuff" })).toBeVisible();
  await expectAccessible(page);
  expect(state.links).toEqual([]);
});

test("a lost connection leaves the button in the email to try again", async ({ page }) => {
  const state = await waitingAccount(page);
  await page.route("**/api/v1/auth/verify-email/link", (route) => route.abort());
  await page.goto("/verify-email?token=good");
  const again = page.getByRole("button", { name: "Verify my email" });
  await expect(again).toBeEnabled();
  await expect(page.getByRole("alert").filter({ hasText: "reach the server" })).toBeVisible();
  await page.unroute("**/api/v1/auth/verify-email/link");
  await again.click();
  await page.waitForURL("**/onboarding");
  expect(state.links).toEqual(["good"]);
});

test("a new account starts on the page it first asked for", async ({ page }) => {
  await waitingAccount(page, { signedIn: false });
  await page.goto("/app/memory");
  await page.waitForURL("**/sign-in?next=**");
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Name").fill("Ann Lee");
  await page.getByLabel("Email").fill("ann@example.com");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await box(page).fill(RIGHT);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app/memory");
});

test("an old link leads to the code where the account waits", async ({ page }) => {
  await waitingAccount(page);
  await page.goto("/verify-email?token=old");
  await page.getByRole("link", { name: "Use a code instead" }).click();
  await expect(box(page)).toBeVisible();
});

test("an account that is not waiting is sent on", async ({ page }) => {
  await signUp(page);
  await page.goto("/verify-email");
  await page.waitForURL("**/onboarding");
});
