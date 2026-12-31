import { beforeEach, expect, test, vi } from "vitest";
import { rememberFirstPage, takeFirstPage } from "@/lib/first-page";

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
});

test("a new account starts once where someone wanted to go", () => {
  rememberFirstPage("/app/settings");
  expect(takeFirstPage()).toBe("/app/settings");
  expect(takeFirstPage()).toBe("/app");
});

test("an app that waits for a yes is not forgotten during sign-up", () => {
  rememberFirstPage("/connect?client_id=x&state=y");
  expect(takeFirstPage()).toBe("/connect?client_id=x&state=y");
});

test.each([
  "/app/chat/1f3c",
  "/app/files/1f3c",
  "//evil.example",
  "https://evil.example",
  "/onboarding",
])("a new account does not start at %s", (path) => {
  rememberFirstPage(path);
  expect(takeFirstPage()).toBe("/app");
});

test("it works without storage", () => {
  vi.stubGlobal("sessionStorage", undefined);
  rememberFirstPage("/app/settings");
  expect(takeFirstPage()).toBe("/app");
});
