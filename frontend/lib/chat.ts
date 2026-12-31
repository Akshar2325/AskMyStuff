import type { WordsOf } from "@/i18n/messages";
import type { AnswerData, ChatMessage, ToolData } from "./types";

export type ToolStep = {
  id: string;
  name: string;
  input: Record<string, unknown>;
  status: "running" | "done" | "failed";
  preview: string | null;
  durationMs: number | null;
};

/** The AI reads this many messages in full, and older ones as a summary. The same number as in
 *  backend/app/api/chat.py. */
export const RECENT_MESSAGES = 10;

/** The AI is too busy to go on right now. True until the next step or word arrives. */
export const isWaiting = (message: ChatMessage) => message.parts.at(-1)?.type === "data-waiting";

export function answerOf(message: ChatMessage): AnswerData | null {
  return message.parts.find((part) => part.type === "data-answer")?.data ?? null;
}

export function textOf(message: ChatMessage): string {
  const checked = answerOf(message)?.text;
  if (checked !== undefined) return checked;
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n\n");
}

/** Join each tool call with the result details that arrive as a separate data part. */
export function toolSteps(message: ChatMessage): ToolStep[] {
  const details = new Map<string, ToolData>();
  for (const part of message.parts) {
    if (part.type === "data-tool") details.set(part.data.toolCallId, part.data);
  }
  const steps: ToolStep[] = [];
  for (const part of message.parts) {
    if (!part.type.startsWith("tool-") || !("toolCallId" in part)) continue;
    const detail = details.get(part.toolCallId);
    steps.push({
      id: part.toolCallId,
      name: part.type.slice("tool-".length),
      input: (part.input ?? {}) as Record<string, unknown>,
      status: detail?.status ?? (part.state === "output-error" ? "failed" : "running"),
      preview: detail?.preview ?? null,
      durationMs: detail?.durationMs ?? null,
    });
  }
  return steps;
}

/** The names the API uses, and the part of "steps" in messages/ with their words. */
const TOOLS = {
  list_documents: "list",
  search_documents: "search",
  get_outline: "outline",
  read_pages: "read",
  compare_documents: "compare",
  summarize_document: "summary",
  calculate: "calculate",
  draw_diagram: "draw",
  create_files: "make",
  read_memory: "recall",
  save_memory: "remember",
  update_memory: "correct",
  forget_memory: "forget",
  calculate_table: "calculate",
} as const;

export function toolLabel(t: WordsOf<"steps">, { name, input, status }: ToolStep): string {
  const tool = TOOLS[name as keyof typeof TOOLS];
  if (!tool) return name;
  const now = status === "running" ? "running" : "done";
  if (tool === "search" && input.query) return t(`search.${now}For`, { query: `${input.query}` });
  if (tool === "compare" && input.topic) return t(`compare.${now}On`, { topic: `${input.topic}` });
  if (tool === "calculate" && input.column)
    return t(`calculate.${now}Of`, { column: `${input.column}` });
  if (tool === "read" && input.start) {
    const [start, end] = [Number(input.start), Number(input.end)];
    return start === end
      ? t(`read.${now}Page`, { page: start })
      : t(`read.${now}Pages`, { start, end });
  }
  return t(`${tool}.${now}`);
}

export const duration = (t: WordsOf<"steps">, ms: number): string =>
  ms < 1000 ? t("ms", { value: ms }) : t("seconds", { value: ms / 1000 });

/** The first question of a new chat waits here while its page opens. */
const firstQuestions = new Map<string, string>();
export const holdFirstQuestion = (threadId: string, text: string) =>
  void firstQuestions.set(threadId, text);
export function takeFirstQuestion(threadId: string): string | undefined {
  const text = firstQuestions.get(threadId);
  firstQuestions.delete(threadId);
  return text;
}

/** The names of the days are in "shell" in messages/. */
export function groupByDay<T extends { updated_at: string }>(items: T[], now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 24 * 60 * 60 * 1000;
  const groups = [
    { label: "today" as const, from: today },
    { label: "yesterday" as const, from: today - day },
    { label: "week" as const, from: today - 7 * day },
    { label: "older" as const, from: -Infinity },
  ].map((group) => ({ ...group, items: [] as T[] }));
  for (const item of items) {
    const time = new Date(item.updated_at).getTime();
    groups.find((group) => time >= group.from)!.items.push(item);
  }
  return groups.filter((group) => group.items.length).map(({ label, items }) => ({ label, items }));
}
