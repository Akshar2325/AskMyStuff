import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SharedConversation } from "@/components/shared-page";
import { loadSharedChat } from "@/lib/shared-chat";
import type { SharedChat } from "@/lib/types";
import english from "@/messages/en.json";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }),
}));
afterEach(() => vi.unstubAllGlobals());

const answers = (make: () => Promise<Response>) => {
  const fetch = vi.fn(make);
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

describe("loading a shared chat", () => {
  it("passes the visitor's address along and keeps nothing", async () => {
    const chat = { title: "Rent", shared_at: "2026-07-01T10:00:00Z", messages: [] };
    const fetch = answers(async () => Response.json(chat));
    expect(await loadSharedChat("good-token")).toEqual(chat);
    const [url, options] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/api\/v1\/shares\/good-token$/);
    expect(options.cache).toBe("no-store");
    expect(options.headers).toEqual({ "X-Forwarded-For": "203.0.113.7" });
  });
  it("knows why there is nothing to read", async () => {
    const status = (code: number) => answers(async () => new Response("{}", { status: code }));
    status(404);
    expect(await loadSharedChat("a")).toBe("off");
    status(429);
    expect(await loadSharedChat("a")).toBe("busy");
    status(502);
    expect(await loadSharedChat("a")).toBe("waking");
    answers(() => Promise.reject(new TypeError("fetch failed")));
    expect(await loadSharedChat("a")).toBe("waking");
  });
  it("never puts a strange token into the address of the API", async () => {
    const fetch = answers(async () => new Response("{}"));
    for (const token of ["..", "a/b", "a?b", "%2e%2e", ""])
      expect(await loadSharedChat(token)).toBe("off");
    expect(fetch).not.toHaveBeenCalled();
  });
});

it("shows what others wrote without running or loading any of it", () => {
  const nasty =
    "Hi <script>alert(1)</script> ![x](https://evil.example/a.png) [go](javascript:alert(1)) [S1] [out](https://example.com) [odd](#cite-S9)";
  const source = { page_start: 1, page_end: 1, section: "Fees", document_name: "<b>lease</b>.pdf" };
  const chat: SharedChat = {
    title: "<img src=x onerror=alert(1)>",
    shared_at: "2026-07-01T23:30:00Z",
    messages: [
      { role: "user", text: nasty },
      {
        role: "assistant",
        text: nasty,
        sources: [{ ...source, number: 1, quotes: ["<i>35 dollars</i>"] }],
      },
    ],
  };
  const page = document.createElement("div");
  page.innerHTML = renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={english}>
      <SharedConversation chat={chat} />
    </NextIntlClientProvider>,
  );
  expect(page.querySelector("img, script, iframe, b, i")).toBeNull();
  expect(page.querySelector("h1")!.textContent).toBe("<img src=x onerror=alert(1)>");
  expect(page.querySelector("time")!.textContent).toBe("July 1, 2026");
  const answer = page.querySelector(".answer")!;
  const links = [...answer.querySelectorAll("a[href]")].map((link) => link.getAttribute("href"));
  expect(links).toEqual(["https://example.com"]);
  expect(answer.querySelector("a[href]")!.getAttribute("rel")).toContain("noopener");
  // The number opens the card with the quoted line. One that stands for nothing is only text.
  const [chip, ...others] = answer.querySelectorAll("button");
  expect(others).toEqual([]);
  expect(page.querySelector(`#${chip.getAttribute("popovertarget")} mark`)!.textContent).toBe(
    "<i>35 dollars</i>",
  );
});
