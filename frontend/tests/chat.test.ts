import { expect, it } from "vitest";
import {
  duration,
  groupByDay,
  holdFirstQuestion,
  takeFirstQuestion,
  textOf,
  toolLabel,
  toolSteps,
} from "@/lib/chat";
import { rejectReason } from "@/lib/files";
import { keys } from "@/lib/queries";
import { safeNext } from "@/lib/safe-next";
import type { ChatMessage } from "@/lib/types";
import { heardText } from "@/lib/voice";

it("joins tool calls with their result details", () => {
  const message = {
    id: "1",
    role: "assistant",
    parts: [
      {
        type: "tool-search_documents",
        toolCallId: "a",
        state: "output-available",
        input: { query: "rent" },
      },
      {
        type: "data-tool",
        data: { toolCallId: "a", status: "done", preview: "8 passages", durationMs: 31 },
      },
    ],
  } as unknown as ChatMessage;
  const [step] = toolSteps(message);
  expect(step).toMatchObject({ status: "done", preview: "8 passages", durationMs: 31 });
  expect(toolLabel(step)).toBe("Searched for “rent”");
});

it("keeps an open chat apart from the chat list, so refreshing the list leaves it alone", () => {
  expect(keys.thread("1")[0]).not.toBe(keys.threads[0]);
});

it("shows the checked text instead of the streamed one", () => {
  const streamed = { type: "text", text: "Here is a snake game" };
  const answer = { type: "data-answer", data: { text: "I couldn't find this in your files." } };
  const message = (parts: unknown[]) => ({ id: "1", role: "assistant", parts }) as ChatMessage;
  expect(textOf(message([streamed]))).toBe(streamed.text);
  expect(textOf(message([streamed, answer]))).toBe(answer.data.text);
});

it("formats durations", () => {
  expect(duration(31)).toBe("31 ms");
  expect(duration(1540)).toBe("1.5 s");
});

it("hands over the first question once", () => {
  holdFirstQuestion("t", "Hello?");
  expect(takeFirstQuestion("t")).toBe("Hello?");
  expect(takeFirstQuestion("t")).toBeUndefined();
});

it("groups chats by day and skips empty groups", () => {
  const now = new Date(2026, 5, 15, 12);
  const at = (day: number) => ({ updated_at: new Date(2026, 5, day, 9).toISOString() });
  expect(groupByDay([at(15), at(14), at(1)], now).map((group) => group.label)).toEqual([
    "Today",
    "Yesterday",
    "Older",
  ]);
});

it("explains why a file is refused", () => {
  expect(rejectReason({ name: "a.PDF", size: 10 })).toBeNull();
  expect(rejectReason({ name: "a.exe", size: 10 })).toMatch(/Only PDF/);
  expect(rejectReason({ name: "a.md", size: 0 })).toMatch(/empty/);
  expect(rejectReason({ name: "a.md", size: 11 * 1024 * 1024 })).toMatch(/10 MB/);
});

it("only follows sign-in redirects inside the app", () => {
  expect(safeNext("/app/chat/1")).toBe("/app/chat/1");
  for (const bad of [null, "//evil.com", "https://evil.com", "/application", "/app\\evil"]) {
    expect(safeNext(bad)).toBe("/app");
  }
});

it("joins what was heard into one line", () => {
  const results = [
    [{ transcript: "किराया कब " }],
    [{ transcript: " " }],
    [{ transcript: "देना है" }],
  ];
  expect(heardText({ results })).toBe("किराया कब देना है");
});
