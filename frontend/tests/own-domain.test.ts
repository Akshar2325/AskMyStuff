// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SITE_URL = "https://ask.example.com";
  process.env.NEXT_PUBLIC_SHARE_ORIGIN_HOST = "shares-origin.example.com";
});
const { ownDomain, shareDomain, visitFor } = await import("@/lib/hosts");
const { proxy } = await import("@/proxy");
const { default: config } = await import("@/next.config");

const TOKEN = "Ab_-".repeat(10) + "xyz";

/** What the service sends along with a visit. */
const assertion = (about: Record<string, unknown>) => {
  const payload = JSON.stringify({ app: "app-1", ref: about.host, ...about });
  return `v1.app_key.${Buffer.from(payload).toString("base64url")}.c2lnbmF0dXJl`;
};

describe("whose address it is", () => {
  it.each([
    "ask.example.com",
    "ASK.example.com:443",
    "askmystuff-git-dev.vercel.app",
    "localhost:3000",
    "web",
    "192.168.1.5:3000",
    "[::1]:3000",
    "printer.local",
    "nas.home.arpa",
    "",
    null,
  ])("%s shows the whole website", (host) => expect(ownDomain(host)).toBeNull());

  it.each([
    "chat.acme.com",
    "acme.com:443",
    "example.com",
    "www.ask.example.com",
    "ask.example.com.evil.org",
    "askxexample.com",
    "evilvercel.app",
    "vercel.app.evil.org",
    "192.168.1.5.evil.org",
  ])("%s is someone else's", (host) =>
    expect(ownDomain(host)).toBe(host.replace(/:\d+$/, "").toLowerCase()),
  );
});

/** Whether a rule of next.config.ts is for this host. Next.js compares it in this way. */
const isFor = (rule: { has?: { type: string; value?: string }[] }, host: string) =>
  (rule.has ?? []).every(({ value }) => new RegExp(`^${value}$`).test(host));

it("closes the API and sends the first page to the website, only on other domains", async () => {
  const rewrites = await config.rewrites!();
  const { beforeFiles } = rewrites as Exclude<typeof rewrites, unknown[]>;
  const api = beforeFiles!.find((rule) => rule.source === "/api/:path*")!;
  const home = (await config.redirects!()).find((rule) => rule.source === "/")!;
  expect(api.destination).toBe("/en/share/~");
  expect(home).toMatchObject({ destination: "https://ask.example.com/", permanent: false });
  for (const rule of [api, home]) {
    expect(isFor(rule, "chat.acme.com")).toBe(true);
    expect(isFor(rule, "ask.example.com.evil.org")).toBe(true);
    for (const host of ["ask.example.com", "preview.vercel.app", "localhost", "10.0.0.7"])
      expect(isFor(rule, host), host).toBe(false);
  }
});

describe("what opens", () => {
  const go = (host: string, path: string, headers = {}) => {
    const response = proxy(
      new NextRequest(`https://${host}${path}`, { headers: { host, ...headers } }),
    );
    const at = (name: string) => {
      const target = response.headers.get(name);
      return target && new URL(target, `https://${host}`).href.replace(`https://${host}`, "");
    };
    return { rewrite: at("x-middleware-rewrite"), redirect: at("location") };
  };

  it("on someone's own domain: their chats, by the long link or a short name", () => {
    const chat = (address: string) => ({ rewrite: `/en/share/${address}`, redirect: null });
    expect(go("chat.acme.com", `/share/${TOKEN}`)).toEqual(chat(TOKEN));
    expect(go("chat.acme.com", "/rent-2027")).toEqual(chat("rent-2027"));
    expect(go("chat.acme.com", "/Rent-2027/")).toEqual(chat("Rent-2027"));
  });

  it("in the language of the visitor", () => {
    const german = { "accept-language": "de" };
    expect(go("chat.acme.com", "/rent-2027", german).rewrite).toBe("/de/share/rent-2027");
  });

  it.each([
    "/app/settings",
    "/app/chat/1",
    "/sign-in/two-step",
    "/docs/own-domain",
    "/share/rent-2027",
    `/share/${TOKEN}/more`,
    "/en",
    "/hi/privacy",
    "/en/app",
    "/a",
    "/rent_2027",
    `/${TOKEN}`,
  ])("nothing of this website is at %s there", (path) => {
    const { rewrite, redirect } = go("chat.acme.com", path);
    expect(redirect).toBeNull();
    // Two letters or an underscore cannot be a name. The API is not even asked.
    expect(rewrite).toBe("/en/share/~");
  });

  it("a page such as /sign-in is only a name there, which the API does not know", () => {
    expect(go("chat.acme.com", "/sign-in").rewrite).toBe("/en/share/sign-in");
    expect(go("chat.acme.com", "/%2e%2e/app").rewrite).toBe("/en/share/app");
  });

  it("the address for Custom Domain API shows shared chats and nothing else", () => {
    const headers = { "x-custom-domain-assertion": assertion({ host: "chat.acme.com" }) };
    expect(go("shares-origin.example.com", "/rent-2027", headers).rewrite).toBe(
      "/en/share/rent-2027",
    );
    expect(go("shares-origin.example.com", "/app/settings", headers).rewrite).toBe("/en/share/~");
  });

  it("Markdown is not a way around it", () => {
    const wants = { accept: "text/markdown" };
    expect(go("chat.acme.com", "/privacy", wants).rewrite).toBe("/en/share/privacy");
  });

  it("on the website, everything is as it was", () => {
    for (const host of ["ask.example.com", "preview.vercel.app"]) {
      expect(go(host, "/sign-in").rewrite).toBe("/en/sign-in");
      expect(go(host, "/").rewrite).toBe("/en");
      expect(go(host, `/share/${TOKEN}`).rewrite).toBe(`/en/share/${TOKEN}`);
      expect(go(host, "/hi/privacy").redirect).toBe("/privacy");
    }
  });
});

it("the header with the domain counts only at the address for Custom Domain API", () => {
  const origin = "shares-origin.example.com";
  const acme = assertion({ host: "chat.acme.com" });
  expect(shareDomain(origin, acme, null)).toBe("chat.acme.com");
  expect(visitFor(origin, acme)).toEqual({ domain: "chat.acme.com", app: "app-1" });
  expect(shareDomain("ask.example.com", acme, null)).toBeNull();
  expect(shareDomain("other.example.com", acme, null)).toBe("other.example.com");
  expect(visitFor("other.example.com", acme)).toBeNull();
  for (const header of [
    null,
    "",
    "chat.acme.com",
    "v1.app_key.bm90IGpzb24.c2ln",
    `v1.app_key.${Buffer.from("null").toString("base64url")}.c2ln`,
    assertion({ host: "chat.acme.com", ref: "chat.other.org" }),
    ...["ask.example.com", origin, "https://chat.acme.com", "a/../b.com", 7, null].map((host) =>
      assertion({ host }),
    ),
  ]) {
    expect(visitFor(origin, header), String(header)).toBeNull();
    expect(shareDomain(origin, header, null)).toBe(origin);
  }
});

it("the name from our own Caddy counts only there too, and not next to an assertion", () => {
  const origin = "shares-origin.example.com";
  expect(shareDomain(origin, null, "CHAT.ACME.COM")).toBe("chat.acme.com");
  expect(shareDomain("ask.example.com", null, "chat.acme.com")).toBeNull();
  expect(shareDomain("other.example.com", null, "chat.acme.com")).toBe("other.example.com");
  const other = assertion({ host: "chat.other.org" });
  expect(shareDomain(origin, other, "chat.acme.com")).toBe("chat.other.org");
  for (const name of ["chat.acme.com, other.com", "ask.example.com", "https://chat.acme.com"])
    expect(shareDomain(origin, null, name)).toBe(origin);
});
