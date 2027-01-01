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
import { rejection } from "@/lib/files";
import { keys } from "@/lib/queries";
import { safeNext } from "@/lib/safe-next";
import type { ChatMessage } from "@/lib/types";
import { heardText, saveVoice, voiceFor } from "@/lib/voice";
import { steps } from "./words";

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
  expect(toolLabel(steps, step)).toBe("Searched for “rent”");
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
  expect(duration(steps, 31)).toBe("31 ms");
  expect(duration(steps, 1540)).toBe("1.5 s");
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
    "today",
    "yesterday",
    "older",
  ]);
});

it("explains why a file is refused", () => {
  expect(rejection({ name: "a.PDF", size: 10 })).toBeNull();
  expect(rejection({ name: "a.exe", size: 10 })?.code).toBe("bad_type");
  expect(rejection({ name: "a.md", size: 0 })?.code).toBe("empty_file");
  const big = rejection({ name: "a.md", size: 11 * 1024 * 1024 });
  expect(big).toMatchObject({ code: "too_large", values: { limit: 10 } });
});

it("only follows sign-in redirects inside the app", () => {
  expect(safeNext("/app/chat/1")).toBe("/app/chat/1");
  expect(safeNext("/app/files?x=1")).toBe("/app/files?x=1");
  expect(safeNext("/connect?client_id=x")).toBe("/connect?client_id=x");
  for (const bad of [
    null,
    "//evil.com",
    "https://evil.com",
    "/application",
    "/connected",
    "/app\\evil",
    "/privacy",
  ]) {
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

it("listens in the language of the website, unless another one was chosen", () => {
  expect(voiceFor("en")).toBe("en-US"); // what this browser says for English
  expect(voiceFor("hi")).toBe("hi-IN");
  saveVoice("gu-IN");
  expect(voiceFor("hi")).toBe("gu-IN");
  saveVoice("");
});
