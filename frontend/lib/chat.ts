import type { AnswerData, ChatMessage, ToolData } from "./types";

export type ToolStep = {
  id: string;
  name: string;
  input: Record<string, unknown>;
  status: "running" | "done" | "failed";
  preview: string | null;
  durationMs: number | null;
};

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

const TOOL_LABEL: Record<string, [running: string, done: string]> = {
  list_documents: ["Checking your files", "Checked your files"],
  search_documents: ["Searching", "Searched"],
  get_outline: ["Reading the outline", "Read the outline"],
  read_pages: ["Reading pages", "Read pages"],
  compare_documents: ["Comparing", "Compared"],
  summarize_document: ["Picking key passages", "Picked key passages"],
  save_memory: ["Saving to memory", "Saved to memory"],
  forget_memory: ["Removing from memory", "Removed from memory"],
};

export function toolLabel(step: ToolStep): string {
  const [running, done] = TOOL_LABEL[step.name] ?? [step.name, step.name];
  const label = step.status === "running" ? running : done;
  if (step.name === "search_documents" && step.input.query) {
    return `${label} for “${step.input.query}”`;
  }
  if (step.name === "compare_documents" && step.input.topic) {
    return `${label} “${step.input.topic}”`;
  }
  if (step.name === "read_pages" && step.input.start) {
    const { start, end } = step.input;
    return start === end
      ? `${label.replace("pages", "page")} ${start}`
      : `${label} ${start} to ${end}`;
  }
  return label;
}

export function duration(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** The first question of a new chat waits here while its page opens. */
const firstQuestions = new Map<string, string>();
export const holdFirstQuestion = (threadId: string, text: string) =>
  void firstQuestions.set(threadId, text);
export function takeFirstQuestion(threadId: string): string | undefined {
  const text = firstQuestions.get(threadId);
  firstQuestions.delete(threadId);
  return text;
}

export function groupByDay<T extends { updated_at: string }>(
  items: T[],
  now = new Date(),
): { label: string; items: T[] }[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 24 * 60 * 60 * 1000;
  const groups = [
    { label: "Today", from: today },
    { label: "Yesterday", from: today - day },
    { label: "Last 7 days", from: today - 7 * day },
    { label: "Older", from: -Infinity },
  ].map((group) => ({ ...group, items: [] as T[] }));
  for (const item of items) {
    const time = new Date(item.updated_at).getTime();
    groups.find((group) => time >= group.from)!.items.push(item);
  }
  return groups.filter((group) => group.items.length).map(({ label, items }) => ({ label, items }));
}
