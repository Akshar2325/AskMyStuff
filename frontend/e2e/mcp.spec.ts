import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { expectAccessible, password, signUp } from "./helpers";

async function withFile(page: Page) {
  const email = await signUp(page);
  await page.getByRole("button", { name: "Add your first file" }).click();
  await page.locator("input[type=file]").setInputFiles("public/samples/rental-agreement.pdf");
  await page.getByRole("button", { name: "Start asking" }).click({ timeout: 30_000 });
  await page.waitForURL("**/app");
  return email;
}

/** A program on this computer that waits for the browser to come back with a code. */
async function program() {
  let arrived: (url: URL) => void;
  const back = new Promise<URL>((resolve) => (arrived = resolve));
  const server = createServer((request, response) => {
    if (request.url?.startsWith("/callback")) arrived(new URL(request.url, "http://127.0.0.1"));
    response.end("Connected");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { back, address: `http://127.0.0.1:${port}/callback`, stop: () => server.close() };
}

async function mcp(request: APIRequestContext, token: string, method: string, params = {}) {
  const answer = await request.post("/mcp", {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json, text/event-stream",
    },
    data: { jsonrpc: "2.0", id: 1, method, params },
  });
  if (!answer.ok()) return { status: answer.status() };
  const data = (await answer.text()).split("\n").find((line) => line.startsWith("data: "))!;
  return { status: 200, result: JSON.parse(data.slice(6)).result };
}

test("an app connects through the sign-in, reads a file and is disconnected", async ({
  page,
  request,
}) => {
  const email = await withFile(page);
  await page.context().clearCookies();

  // What an app does by itself: it finds out where to sign in, and says who it is.
  const refused = await request.post("/mcp", { data: {} });
  expect(refused.status()).toBe(401);
  const about = refused.headers()["www-authenticate"].match(/resource_metadata="([^"]+)"/)![1];
  const { resource, authorization_servers } = await (await request.get(about)).json();
  const server = await (
    await request.get(`${authorization_servers[0]}/.well-known/oauth-authorization-server`)
  ).json();
  const app = await program();
  const registered = await request.post(server.registration_endpoint, {
    data: { client_name: "Reading helper", redirect_uris: [app.address] },
  });
  const { client_id } = await registered.json();
  const verifier = randomBytes(32).toString("base64url");
  const wish = new URL(server.authorization_endpoint);
  wish.search = new URLSearchParams({
    client_id,
    resource,
    redirect_uri: app.address,
    response_type: "code",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "a state",
  }).toString();

  // The person signs in on the way and comes back to the question.
  await page.goto(wish.href);
  await page.waitForURL("**/sign-in?**");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Let Reading helper read your files?",
  );
  await expect(page.getByText("127.0.0.1, on this computer")).toBeVisible();
  await expect(page.getByText("We did not check it.")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("switch", { name: "Chats" }).click();
  await page.getByRole("button", { name: "Allow" }).click();
  const back = await app.back;
  app.stop();
  expect(back.searchParams.get("state")).toBe("a state");
  expect(back.searchParams.get("iss")).toBe(server.issuer);

  const tokens = await (
    await request.post(server.token_endpoint, {
      form: {
        grant_type: "authorization_code",
        code: back.searchParams.get("code")!,
        code_verifier: verifier,
        redirect_uri: app.address,
        client_id,
        resource,
      },
    })
  ).json();
  expect(tokens.scope).toBe("files:read ask");
  const { result } = await mcp(request, tokens.access_token, "tools/call", {
    name: "search_files",
    arguments: { query: "late fee" },
  });
  const [best] = result.structuredContent.passages;
  expect(best.file).toBe("rental-agreement.pdf");

  // The link of a passage opens the file at its page.
  await page.goto(best.url);
  await expect(
    page.getByRole("link", { name: `Open the original at page ${best.page_start}` }),
  ).toBeVisible();

  await page.goto("/app/settings");
  const row = page.getByRole("listitem").filter({ hasText: "Reading helper" });
  await expect(row).toContainText("Files, Questions");
  await row.getByRole("button", { name: "Disconnect Reading helper" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByText("No app is connected yet.")).toBeVisible();
  expect((await mcp(request, tokens.access_token, "tools/list")).status).toBe(401);
});

test("a key is made, shown once, used and taken back", async ({ page, request, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signUp(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await page.waitForURL("**/app");
  await page.goto("/app/settings");
  await page.getByRole("button", { name: "Make a key" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("My script");
  await dialog.getByLabel("Chats").uncheck();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Make a key" }).click();
  await dialog.getByRole("button", { name: "Copy key" }).click();
  const key = await page.evaluate(() => navigator.clipboard.readText());
  expect(key).toMatch(/^ams_key_[\w-]{43}$/);
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(key)).toHaveCount(0);

  const { result } = await mcp(request, key, "tools/list");
  const tools = result.tools.map((tool: { name: string }) => tool.name);
  expect(tools).toContain("search_files");
  expect(tools).not.toContain("read_chat");
  const wrongDoor = await request.get("/api/v1/account", {
    headers: { Authorization: `Bearer ${key}` },
  });
  expect(wrongDoor.status()).toBe(401);

  await page.reload();
  const row = page.getByRole("listitem").filter({ hasText: "My script" });
  await expect(row).toContainText(`Key ending in ${key.slice(-4)}`);
  await expectAccessible(page);
  await row.getByRole("button", { name: "Disconnect My script" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  await expect(row).toHaveCount(0);
  expect((await mcp(request, key, "tools/list")).status).toBe(401);
});

test("the page for an app sends nobody anywhere by itself", async ({ page }) => {
  await signUp(page);
  await page.goto("/connect");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("There is nothing to allow");
  await page.goto("/connect?client_id=unknown&redirect_uri=https%3A%2F%2Fevil.example%2F");
  await expect(page.getByText("This app is not known here.")).toBeVisible();
  await expect(page.locator('a[href*="evil.example"]')).toHaveCount(0);
});

test("the guide explains it, also to programs", async ({ page, request }) => {
  await page.goto("/mcp");
  await page.waitForURL("**/docs/mcp");
  await expectAccessible(page);
  await page.getByRole("link", { name: "Claude Code" }).click();
  await expect(page.getByRole("heading", { name: "Claude Code" })).toBeInViewport();
  const asked = await request.get("/docs/mcp", { headers: { accept: "text/markdown" } });
  expect(await asked.text()).toContain("claude mcp add --transport http");
  expect(await (await request.get("/docs/mcp.md")).text()).toBe(await asked.text());
  expect(await (await request.get("/docs.md")).text()).toContain("/docs/mcp)");
  await page.goto("/docs");
  await expectAccessible(page);
  await page.getByRole("link", { name: /Claude, ChatGPT/ }).click();
  await page.waitForURL("**/docs/mcp");
});
