import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, password, signUp } from "./helpers";

/**
 * The six digits an authenticator app would show. No code works twice, so signing in takes the one after
 * the set-up. Asking for later codes, not earlier ones, still works when 30 seconds end in between.
 */
function appCode(key: string, steps = 0) {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...key].map((letter) => letters.indexOf(letter).toString(2).padStart(5, "0"));
  const bytes = bits.join("").match(/.{8}/g)!;
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + steps));
  const secret = Buffer.from(bytes.map((byte) => Number.parseInt(byte, 2)));
  const hash = createHmac("sha1", secret).update(time).digest();
  const number = hash.readUInt32BE(hash.at(-1)! & 15) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, "0");
}

/** A device with a fingerprint reader, as Chrome plays it for tests. */
async function addDevice(page: Page) {
  const browser = await page.context().newCDPSession(page);
  await browser.send("WebAuthn.enable");
  const { authenticatorId } = await browser.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  /** Off, the device waits as if nobody touches it. Otherwise it answers the email field at once. */
  const touch = (enabled: boolean) =>
    browser.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled });
  /** On from the next request. A request that is already waiting would not notice the touch. */
  const touchNext = () =>
    page.route(
      "**/auth/passkey-options",
      async (route) => {
        await touch(true);
        await route.continue();
      },
      { times: 1 },
    );
  return { touch, touchNext };
}

async function openSecurity(page: Page) {
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  await page.goto("/app/settings#security");
  await expect(page.getByText(/^Two-step login is/)).toBeVisible();
}

async function setUpApp(page: Page) {
  await page.getByRole("button", { name: "Set up", exact: true }).click();
  const setup = page.getByRole("dialog", { name: "Set up an authenticator app" });
  await expect(setup.getByRole("img", { name: /QR code/ })).toBeVisible();
  const key = (await setup.getByText(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/).innerText()).replace(
    / /g,
    "",
  );
  return { setup, key };
}

async function saveCodes(page: Page) {
  const dialog = page.getByRole("dialog", { name: /Save your/ });
  await expect(dialog).toBeVisible();
  const codes = await dialog.getByRole("listitem").allInnerTexts();
  expect(new Set(codes).size).toBe(10);
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
  return codes;
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: /Test Person/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL("/");
}

async function signIn(page: Page, email: string, secret: string, next = "/app/files") {
  await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(secret);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("add a passkey, sign out and sign in with it", async ({ page }) => {
  const device = await addDevice(page);
  const email = await signUp(page);
  await openSecurity(page);
  await expect(page.getByText("Two-step login is off.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByRole("dialog", { name: /Two-step login is on/ })).toBeVisible();
  await expectAccessible(page);
  // The window stays until the codes are saved.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Done" })).toBeDisabled();
  await saveCodes(page);
  await expect(page.getByText("10 of 10 left", { exact: false })).toBeVisible();

  await page.getByRole("button", { name: "Options for Linux computer" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByLabel("Name").last().fill("Work laptop");
  await page.getByRole("button", { name: "Save", exact: true }).last().click();
  await expect(page.getByText("Work laptop")).toBeVisible();
  // One device keeps one passkey for one person.
  await page.getByRole("button", { name: "Add another" }).click();
  await expect(page.getByText("This device already has a passkey for your account.")).toBeVisible();
  await expectAccessible(page);
  await signOut(page);

  // By itself, without a password.
  await device.touch(false);
  const offered = page.waitForResponse("**/auth/passkey-options");
  await page.goto("/sign-in?next=/app/files");
  await offered;
  // Only now, or the device would answer the email field before the button is pressed.
  await device.touchNext();
  await page.getByRole("button", { name: "Use a passkey" }).click();
  await page.waitForURL("/app/files");
  await signOut(page);

  // As the second step after a password.
  await device.touch(false);
  await signIn(page, email, password);
  await page.waitForURL("**/sign-in/two-step?next=**");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Confirm it’s you");
  await expectAccessible(page);
  await device.touch(true);
  await page.getByRole("button", { name: "Use a passkey" }).click();
  await page.waitForURL("/app/files");
});

test("the browser offers a passkey in the email field", async ({ page }) => {
  await addDevice(page);
  await signUp(page);
  await openSecurity(page);
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await saveCodes(page);
  await signOut(page);
  // Chrome's test device picks the offer in the field straight away.
  await page.goto("/sign-in?next=/app/memory");
  await page.waitForURL("/app/memory");
});

test("set up an app, sign in with a code, and lose the phone", async ({ page }) => {
  const email = await signUp(page);
  await openSecurity(page);
  const { setup, key } = await setUpApp(page);
  await expectAccessible(page);
  await setup.getByLabel("6-digit code").fill("000000");
  await expect(setup.getByRole("alert")).toContainText("That code is not right");
  await setup.getByLabel("6-digit code").fill(appCode(key));
  await expect(page.getByRole("dialog", { name: /Two-step login is on/ })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toBe("askmystuff-backup-codes.txt");
  const codes = await saveCodes(page);
  await signOut(page);

  await signIn(page, email, password);
  await page.waitForURL("**/sign-in/two-step?next=**");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Enter your code");
  await expectAccessible(page);
  // Not signed in yet, whatever address is opened.
  await page.goto("/app");
  await page.waitForURL("**/sign-in?next=**");
  await page.goto("/sign-in/two-step?next=/app/files");
  await page.getByLabel("6-digit code").fill("000000");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("That code is not right");
  await page.getByLabel("6-digit code").fill(appCode(key, 1));
  await page.waitForURL("/app/files");
  await signOut(page);

  // The phone is gone: a backup code, a new password, and straight to where the phone is removed.
  await signIn(page, email, password);
  await page.getByRole("button", { name: "Use a backup code" }).click();
  await expectAccessible(page);
  await page.getByLabel("Backup code").fill(codes[0].toUpperCase());
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL("**/reset-password");
  await expect(page.getByText("Your backup code worked.", { exact: false })).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel("New password").fill("another-long-pass");
  await page.getByRole("button", { name: "Save and sign in" }).click();
  await page.waitForURL("**/app/settings?lost=device#security");
  await expect(page.getByText("Did you lose a device?", { exact: false })).toBeInViewport();
  await expect(page.getByText("9 of 10 left", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Options for the authenticator app" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await expect(page.getByText("It is your only method", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByText("Two-step login is off.", { exact: false })).toBeVisible();
});

test("a backup code in the password field gives a new password and no more", async ({ page }) => {
  const email = await signUp(page);
  await openSecurity(page);
  const { setup, key } = await setUpApp(page);
  await setup.getByLabel("6-digit code").fill(appCode(key));
  const codes = await saveCodes(page);
  await signOut(page);

  await signIn(page, email, codes[0]);
  await page.waitForURL("**/reset-password");
  await expect(
    page.getByText("That was one of your backup codes.", { exact: false }),
  ).toBeVisible();
  await page.getByLabel("New password").fill("another-long-pass");
  await page.getByRole("button", { name: "Save password" }).click();
  await page.waitForURL("**/sign-in");
  // The same code is used up, and the second step is still asked for.
  await signIn(page, email, codes[0]);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("do not match");
  await signIn(page, email, "another-long-pass");
  await page.waitForURL("**/sign-in/two-step?next=**");
  await page.getByLabel("6-digit code").fill(appCode(key, 1));
  await page.waitForURL("/app/files");
});

test("an old session has to prove who is there", async ({ page }) => {
  await signUp(page);
  await openSecurity(page);
  // Ten minutes are too long for a test, so the first answer is played here.
  let asked = 0;
  await page.route("**/api/v1/security/app", (route) =>
    asked++ === 0
      ? route.fulfill({
          status: 403,
          json: { error: { code: "proof_needed", message: "Confirm that it is you first." } },
        })
      : route.continue(),
  );
  await page.getByRole("button", { name: "Set up", exact: true }).click();
  const proof = page.getByRole("dialog", { name: "Confirm it’s you" });
  await proof.getByLabel("Your password").fill("not-my-password");
  await proof.getByRole("button", { name: "Confirm" }).click();
  await expect(proof.getByRole("alert")).toHaveText("That password is not right.");
  await expectAccessible(page);
  await proof.getByLabel("Your password").fill(password);
  await proof.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("dialog", { name: "Set up an authenticator app" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  // Closing the window leaves everything as it was.
  asked = 0;
  await page.getByRole("button", { name: "Set up", exact: true }).click();
  await proof.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("Nothing was changed.")).toBeVisible();
  await expect(page.getByText("Two-step login is off.", { exact: false })).toBeVisible();
});

test("a second step without a sign-in leads back", async ({ page }) => {
  await page.goto("/sign-in/two-step?next=https://evil.example");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Start again");
  await page.getByRole("link", { name: "Back to sign in" }).click();
  await page.waitForURL("**/sign-in?next=%2Fapp");
});

const refusal = (status: number, code: string) => ({
  status,
  json: { error: { code, message: code } },
});

test("an address nobody checked is verified before the first method", async ({ page }) => {
  const email = await signUp(page);
  await openSecurity(page);
  // The API under test has no mail server, so it never asks. These answers stand in for it.
  let verified = false;
  let tries = 0;
  const state = () => {
    const sent = tries > 1; // the mail server takes the second one
    return { due: false, email, resend_in: sent ? 60 : 0, sent, expired: !sent };
  };
  await page.route("**/api/v1/security/app", (route) =>
    verified ? route.continue() : route.fulfill(refusal(403, "verify_first")),
  );
  await page.route("**/api/v1/auth/verify-email**", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: state() });
    verified = route.request().postDataJSON().code === "482913";
    return route.fulfill(verified ? { status: 204 } : refusal(400, "wrong_code"));
  });
  await page.route("**/api/v1/auth/verify-email/start", (route) => {
    tries++;
    return route.fulfill(tries > 1 ? { json: state() } : refusal(503, "email_not_sent"));
  });

  await page.getByRole("button", { name: "Set up", exact: true }).click();
  const window = page.getByRole("dialog", { name: "Verify your email first" });
  await expect(window.getByText(email)).toBeVisible();
  await expect(window.getByRole("alert")).toHaveText(
    "The email could not be sent. Try again later.",
  );
  await window.getByRole("button", { name: "Send a new code" }).click();
  const box = window.getByLabel("Your code");
  await expect(box).toBeFocused();
  await expect(window.getByRole("button", { name: /^Send a new code in/ })).toBeDisabled();
  await expectAccessible(page);
  await page.keyboard.type("111111");
  await expect(window.getByRole("alert")).toContainText("That code is not right");
  await expect(box).toHaveValue("");
  await page.keyboard.type("482913");
  // It goes on with what was asked for.
  await expect(page.getByRole("dialog", { name: "Set up an authenticator app" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  verified = false;
  await page.getByRole("button", { name: "Set up", exact: true }).click();
  await window.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("Nothing was changed.")).toBeVisible();
});

test("a passkey picked in the email field is offered again after an error", async ({ page }) => {
  await addDevice(page);
  await signUp(page);
  await openSecurity(page);
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await saveCodes(page);
  await signOut(page);

  let asked = 0;
  let wake = () => {};
  const awake = new Promise<void>((resolve) => (wake = resolve));
  await page.route("**/api/v1/auth/passkey", async (route) => {
    if (++asked === 1) return route.fulfill({ status: 503, body: "asleep" });
    await awake;
    return route.continue();
  });
  await page.goto("/sign-in?next=/app/memory");
  // Chrome's test device picks each offer in the field straight away.
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Can't reach the server", {
    timeout: 20_000,
  });
  // So a second one was made.
  await expect.poll(() => asked).toBe(2);
  wake();
  await page.waitForURL("/app/memory");
});

test("“This wasn’t me” needs a press and leads to a new password", async ({ page }) => {
  const pressed: string[] = [];
  let saved = false;
  await page.route("**/api/v1/auth/not-me", (route) => {
    pressed.push(route.request().postDataJSON().token);
    return pressed.length === 1
      ? route.fulfill({ json: { new_password: true } })
      : route.fulfill(refusal(400, "notice_over"));
  });
  await page.route("**/api/v1/auth/new-password", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { has_password: true, signs_in: false, older_changes: 2 } });
    saved = true;
    return route.fulfill({ json: { account: null } });
  });
  await page.goto("/not-me?token=from-the-email");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Wasn’t this you?");
  await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(1);
  await expectAccessible(page);
  // Mail scanners open links. Opening the page alone changes nothing.
  expect(pressed).toEqual([]);
  await page.getByRole("button", { name: "This wasn’t me" }).click();
  await page.waitForURL("**/reset-password?why=not-me");
  await expect(page.getByText("Everyone is signed out", { exact: false })).toBeVisible();
  // The newest email does not undo what came before it.
  await expect(
    page.getByRole("status").filter({ hasText: "There were 2 other changes" }),
  ).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel("New password").fill("another-long-pass");
  await page.getByRole("button", { name: "Save password" }).click();
  await page.waitForURL("**/sign-in");
  expect(saved).toBe(true);
  expect(pressed).toEqual(["from-the-email"]);

  for (const address of ["/not-me?token=from-the-email", "/not-me"]) {
    await page.goto(address);
    if (address.includes("token"))
      await page.getByRole("button", { name: "This wasn’t me" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "This link does not work anymore",
    );
  }
  await expectAccessible(page);
  await page.getByRole("link", { name: "Choose a new password" }).click();
  await page.waitForURL("**/forgot-password");
});
