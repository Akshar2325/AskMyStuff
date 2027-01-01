import { expect, type Page, test } from "@playwright/test";
import { expectAccessible, signUp } from "./helpers";

/** Chrome finds this name on this computer. Nobody has connected it, and no request goes out. */
const FOREIGN = "chat.acme.example";
const { port } = new URL(process.env.WEB_URL ?? "http://localhost:3000");
test.use({
  launchOptions: { args: [`--host-resolver-rules=MAP ${FOREIGN} 127.0.0.1`] },
});

test("on another domain there is no website, no app and no API", async ({ page }) => {
  const there = `http://${FOREIGN}:${port}`;
  for (const path of [
    "/sign-in",
    "/app",
    "/app/settings",
    "/privacy",
    "/en/sign-in",
    "/share/none",
    `/share/${"x".repeat(43)}`,
    "/some-name",
    "/api/v1/health",
    "/api/v1/account",
    "/mcp",
    "/.well-known/oauth-protected-resource",
    "/pdfjs/none.js",
    "/docs/own-domain.md",
    "/llms.txt",
    "/privacy.md",
    "/sw.js",
    "/robots.txt",
    "/sitemap.xml",
    "/manifest.webmanifest",
    "/offline.html",
    "/samples/rental-agreement.pdf",
    "/opengraph-image.png",
  ]) {
    const response = (await page.goto(there + path))!;
    expect(response.status(), path).toBe(404);
    expect(response.url(), path).toBe(there + path);
    await expect(page.getByRole("heading", { level: 1 }), path).toHaveText(
      "There is no shared chat here",
    );
  }
  await expect(page.locator("header")).toContainText(FOREIGN);
  await expect(page.getByRole("textbox")).toHaveCount(0);
  // Every way out leads to the website itself.
  for (const link of await page.getByRole("link").all())
    expect(await link.getAttribute("href")).toBe(`http://localhost:${port}/`);
  await expect(page.getByRole("link", { name: "Made with AskMyStuff" })).toBeVisible();
  await expectAccessible(page);

  const sent = (await page.request.get(`http://localhost:${port}/share/none`)).headers();
  expect(sent["strict-transport-security"]).toContain("includeSubDomains");
  const headers = { Host: FOREIGN };
  const foreign = await page.request.get(`http://localhost:${port}/some-name`, { headers });
  // The rest of someone else's domain is not ours to decide about.
  expect(foreign.headers()["strict-transport-security"]).toBe("max-age=86400");
  expect(foreign.headers()["x-robots-tag"]).toContain("noindex");
  expect(foreign.headers()["referrer-policy"]).toBe("no-referrer");
  const signIn = await page.request.post(`http://localhost:${port}/api/v1/auth/sign-in`, {
    headers,
    data: { email: "a@example.com", password: "long-enough-pass" },
  });
  expect(signIn.status()).toBeGreaterThanOrEqual(400);
  expect(await signIn.text()).not.toContain("bad_credentials");
});

test("the address for Custom Domain API knows which domain a visit is for", async ({ page }) => {
  const where = `http://localhost:${port}/share/domain.json`;
  const at = async (headers: Record<string, string>) =>
    (await page.request.get(where, { headers })).json();
  const site = "askmystuff";
  expect(await at({})).toEqual({ site, domain: null });
  expect(await at({ Host: FOREIGN })).toEqual({ site, domain: FOREIGN });
  // The header is only for that one address, or anyone could rename any page.
  const about = { app: "app-1", host: "chat.acme.com", ref: "chat.acme.com" };
  const payload = Buffer.from(JSON.stringify(about)).toString("base64url");
  const named = { "X-Custom-Domain-Assertion": `v1.app_key.${payload}.c2lnbmF0dXJl` };
  expect(await at({ Host: FOREIGN, ...named })).toEqual({ site, domain: FOREIGN });
  expect(await at(named)).toEqual({ site, domain: null });
  const origin = process.env.SHARE_ORIGIN;
  test.skip(!origin, "The site was built without NEXT_PUBLIC_SHARE_ORIGIN_HOST");
  expect(await at({ Host: origin!, ...named })).toEqual({ site, domain: "chat.acme.com" });
  expect(await at({ Host: origin! })).toEqual({ site, domain: origin });
  // What the service itself asks for.
  const known = async (path: string, headers: Record<string, string>) => {
    const url = `http://localhost:${port}/.well-known/custom-domain-${path}`;
    const answer = await page.request.get(url, { headers });
    return answer.ok() ? answer.text() : answer.status();
  };
  const workspace = await known("workspace", { Host: origin!, ...named });
  expect(JSON.parse(String(workspace))).toEqual({ reference: about.ref, application: "app-1" });
  expect(await known("origin-verification", { Host: origin! })).toBe(process.env.ORIGIN_TOKEN);
  const elsewhere: Record<string, string>[] = [{}, { Host: FOREIGN }];
  for (const headers of elsewhere) {
    expect(await known("workspace", { ...headers, ...named })).toBe(404);
    expect(await known("origin-verification", headers)).toBe(404);
  }
  for (const path of [
    "/app/settings",
    "/sign-in/two-step",
    "/api/v1/health",
    "/mcp",
    "/llms.txt",
  ]) {
    const closed = await page.request.get(`http://localhost:${port}${path}`, {
      headers: { Host: origin!, ...named },
    });
    expect(closed.status(), path).toBe(404);
  }
});

test("the first page of another domain leads to the website", async ({ page }) => {
  await page.goto(`http://${FOREIGN}:${port}/`);
  expect(page.url()).toBe(`http://localhost:${port}/`);
});

const LOOK = { name: null, accent: "yellow", logo: null, preview: null };
const RECORDS = [
  {
    type: "CNAME",
    host: "chat",
    name: "chat.acme.com",
    value: "edge.customdomainapi.com",
    found: false,
  },
  {
    type: "TXT",
    host: "_custom-domain-challenge.chat",
    name: "_custom-domain-challenge.chat.acme.com",
    value: "custom-domain-verify=1a2b3c4d5e6f7a8b9c0d",
    found: false,
  },
];

/** This server has no key for Custom Domain API, so the page talks to a stand-in for these endpoints. */
async function standIn(page: Page) {
  const state = {
    offered: true,
    domain: null as null | Record<string, unknown>,
    look: LOOK as Record<string, unknown>,
    next: "waiting",
    chosen: "hosted",
    providers: [{ id: "hosted", used: 18, limit: 25 }],
  };
  const say = (status: string) => ({
    name: "chat.acme.com",
    provider: state.chosen,
    status,
    records: RECORDS.map((record) => ({ ...record, found: status === "working" })),
    checked_at: new Date().toISOString(),
    kept_until: status === "working" ? null : new Date(Date.now() + 6e8).toISOString(),
  });
  await page.route("**/api/v1/own-domain**", async (route) => {
    const request = route.request();
    const action = `${request.method()} ${new URL(request.url()).pathname.split("/own-domain")[1]}`;
    if (action === "POST ") {
      if (request.postDataJSON().name === "chat.taken.com") {
        const error = { code: "domain_taken", message: "Another account has it." };
        return route.fulfill({ status: 409, json: { error } });
      }
      state.chosen = request.postDataJSON().provider;
      state.domain = say("waiting");
      return route.fulfill({ status: 201, json: state.domain });
    }
    if (action === "POST /check") {
      state.domain = say(state.next);
      return route.fulfill({ json: state.domain });
    }
    if (action === "DELETE ") {
      state.domain = null;
      return route.fulfill({ status: 204 });
    }
    if (action === "PUT /look") {
      state.look = { ...state.look, ...request.postDataJSON() };
      return route.fulfill({ json: state.look });
    }
    if (action.endsWith("/pictures/logo")) {
      const logo = request.method() === "PUT" ? "/icons/icon-192.png" : null;
      state.look = { ...state.look, logo };
      return route.fulfill({ json: state.look });
    }
    return route.fulfill({
      json: {
        offered: true,
        domain: state.domain,
        providers: state.providers,
        look: state.look,
      },
    });
  });
  return state;
}

test("settings connect a domain, shape its pages and remove it", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  await page.goto("/app/settings");
  await expect(page.getByRole("heading", { name: "Shared links" })).toBeVisible();
  // Without a key for Custom Domain API nobody hears of it.
  await expect(page.getByRole("heading", { name: "Your own domain" })).toHaveCount(0);

  const state = await standIn(page);
  await page.reload();
  const own = page.locator("#own-domain");
  const field = own.getByLabel("Subdomain");
  await field.fill("chat.taken.com");
  await own.getByRole("button", { name: "Connect" }).click();
  await expect(own.getByRole("alert")).toHaveText("Another account has connected this domain.");
  await field.fill("chat.acme.com");
  await own.getByRole("button", { name: "Connect" }).click();

  await expect(own.getByText("Waiting for your DNS")).toBeVisible();
  const records = own.getByRole("list", { name: "DNS records to add" }).getByRole("listitem");
  await expect(records).toHaveCount(2);
  await expect(records.first()).toContainText("In full: chat.acme.com");
  await records.first().getByRole("button", { name: "Copy value" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(RECORDS[0].value);
  await expectAccessible(page);

  state.next = "working";
  await own.getByRole("button", { name: "Check now" }).click();
  await expect(own.getByText("Working", { exact: true })).toBeVisible();
  await expect(records).toHaveCount(0);

  const example = page.getByTestId("look-page");
  await expect(example).toContainText("chat.acme.com");
  await own.getByLabel("Name at the top").fill("Acme Homes");
  await own.getByText("Mint").click();
  await expect(example).toContainText("Acme Homes");
  await own.getByRole("button", { name: "Save look" }).click();
  await expect(page.getByText("Look saved")).toBeVisible();
  expect(state.look).toMatchObject({ name: "Acme Homes", accent: "mint" });
  await own
    .locator("input[type=file]")
    .first()
    .setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from("x") });
  await expect(example.locator("img")).toBeVisible();
  await expectAccessible(page);
  await own.getByRole("button", { name: "Remove logo" }).click();
  await expect(example.locator("img")).toHaveCount(0);

  state.next = "broken";
  await page.reload();
  await expect(own.getByText("Not working any more")).toBeVisible();
  await own.getByRole("button", { name: "Remove domain" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove domain" }).click();
  await expect(field).toBeVisible();
});

test("sharing offers both addresses and a short name", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Add your first file" }).click();
  await page.locator("input[type=file]").setInputFiles("public/samples/rental-agreement.pdf");
  await page.getByRole("button", { name: "Start asking" }).click({ timeout: 30_000 });
  await page.waitForURL("**/app");
  await page.getByLabel("Your question").fill("How much is the late fee?");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Copy answer" })).toBeVisible({ timeout: 30_000 });
  // The real answer of the API, as it is while a domain works.
  let name: string | null = null;
  await page.route("**/api/v1/threads/*/share**", async (route) => {
    const naming = route.request().url().endsWith("/name");
    if (naming) name = route.request().postDataJSON().name || null;
    const url = route.request().url().replace("/name", "");
    const real = await route.fetch(naming ? { url, method: "GET", postData: "" } : {});
    const share = await real.json();
    const path = name ?? `share/${share?.url.split("/").at(-1)}`;
    const own = { host: "chat.acme.com", url: `https://chat.acme.com/${path}`, name };
    await route.fulfill({ json: share && { ...share, own } });
  });
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share this chat" });
  await dialog.getByRole("button", { name: "Create link" }).click();
  const link = dialog.getByLabel("Link to the shared chat");
  await expect(link).toHaveValue(/^https:\/\/chat\.acme\.com\/share\/[\w-]{43}$/);
  await expect(dialog.getByText("others can guess it")).toBeVisible();
  await dialog.getByLabel("Short name").fill("rent-2027");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(link).toHaveValue("https://chat.acme.com/rent-2027");
  await expect(dialog.getByRole("link", { name: "Open" })).toHaveAttribute(
    "href",
    "https://chat.acme.com/rent-2027",
  );
  await expectAccessible(page);
  await dialog.getByText("AskMyStuff").click();
  await expect(link).toHaveValue(/^http:\/\/localhost:\d+\/share\/[\w-]{43}$/);
  await expect(dialog.getByLabel("Short name")).toHaveCount(0);
});

test("someone chooses between two ways, and a full one cannot be chosen", async ({ page }) => {
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  const state = await standIn(page);
  state.providers = [
    { id: "hosted", used: 18, limit: 25 },
    { id: "caddy", used: 3, limit: 200 },
  ];
  await page.goto("/app/settings");
  const own = page.locator("#own-domain");
  const hosted = own.getByRole("radio", { name: /Custom Domain API/ });
  const caddy = own.getByRole("radio", { name: /Caddy/ });
  await expect(hosted).toBeChecked();
  await expect(own.getByText("18 of 25 places used")).toBeVisible();
  await expectAccessible(page);
  const shot = async (name: string) => {
    if (process.env.SHOT) await own.screenshot({ path: `${process.env.SHOT}/way-${name}.png` });
  };
  await shot("both");

  state.providers[0].used = 25;
  await page.reload();
  await expect(hosted).toBeDisabled();
  await expect(caddy).toBeChecked();
  await expect(own.getByText("Full: 25 of 25 places used")).toBeVisible();
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await shot("full-dark");
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 375, height: 800 });
  await shot("full-phone");
  const sent = page.waitForRequest((request) => request.method() === "POST");
  await own.getByLabel("Subdomain").fill("chat.acme.com");
  await own.getByRole("button", { name: "Connect" }).click();
  expect((await sent).postDataJSON()).toEqual({ name: "chat.acme.com", provider: "caddy" });
  await expect(own.getByText("Connected through Our own server (Caddy)")).toBeVisible();

  state.domain = null;
  state.providers[1].used = 200;
  await page.reload();
  await expect(own.getByText("All places are taken right now.", { exact: false })).toBeVisible();
  await expect(own.getByRole("button", { name: "Connect" })).toBeDisabled();
});
