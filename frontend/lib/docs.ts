/**
 * The guides under /docs, put together from messages/. The pages and their Markdown versions are both
 * made from these, so they say the same. tests/mcp-docs.test.ts compares the numbers and the tools with
 * the API.
 */
import type { AllWords } from "@/i18n/messages";
import { SITE_URL } from "./content";

export const MCP_URL = `${SITE_URL}/mcp`;

export type Block =
  | { text: string }
  | { list: string[] }
  | { steps: string[] }
  | { code: string }
  | { terms: { name: string; text: string; code?: boolean }[] };

export type Guide = {
  title: string;
  intro: string;
  /** Something to copy that the whole guide is about. */
  address?: { label: string; value: string };
  sections: { id: string; title: string; blocks: Block[] }[];
};

/** What an app can do, in the order the API lists it. */
export const MCP_TOOLS = [
  "list_files",
  "list_projects",
  "search_files",
  "get_outline",
  "read_pages",
  "summarize_file",
  "compare_files",
  "ask",
  "list_chats",
  "search_chats",
  "read_chat",
  "search",
  "fetch",
] as const;

export const MCP_LIMITS = { calls: 60, searches: 30, asks: 5, apps: 30, keys: 10, days: 60 };

const json = (value: object) => JSON.stringify(value, null, 2);
const server = (extra?: object) =>
  json({ mcpServers: { askmystuff: { type: "http", url: MCP_URL, ...extra } } });

export function mcpGuide(t: AllWords): Guide {
  const { calls, searches, asks, apps, keys, days } = MCP_LIMITS;
  return {
    title: t("docs.mcp.title"),
    intro: t("docs.mcp.intro"),
    address: { label: t("docs.mcp.address"), value: MCP_URL },
    sections: [
      {
        id: "why",
        title: t("docs.mcp.does.title"),
        blocks: [
          { text: t("docs.mcp.does.text") },
          { list: [t("docs.mcp.does.first"), t("docs.mcp.does.second"), t("docs.mcp.does.third")] },
        ],
      },
      {
        id: "start",
        title: t("docs.mcp.start.title"),
        blocks: [
          { text: t("docs.mcp.start.account") },
          { text: t("docs.mcp.start.allow", { host: new URL(SITE_URL).host }) },
        ],
      },
      {
        id: "claude",
        title: t("docs.mcp.claude.title"),
        blocks: [
          {
            steps: [
              t("docs.mcp.claude.open"),
              t("docs.mcp.claude.add"),
              t("docs.mcp.claude.enter"),
              t("docs.mcp.claude.connect"),
              t("docs.mcp.claude.use"),
            ],
          },
          { text: t("docs.mcp.claude.team") },
        ],
      },
      {
        id: "claude-code",
        title: t("docs.mcp.claudeCode.title"),
        blocks: [
          { text: t("docs.mcp.claudeCode.run") },
          { code: `claude mcp add --transport http --scope user askmystuff ${MCP_URL}` },
          { text: t("docs.mcp.claudeCode.signIn") },
        ],
      },
      {
        id: "chatgpt",
        title: t("docs.mcp.chatgpt.title"),
        blocks: [
          {
            steps: [
              t("docs.mcp.chatgpt.open"),
              t("docs.mcp.chatgpt.add"),
              t("docs.mcp.chatgpt.enter"),
              t("docs.mcp.chatgpt.create"),
              t("docs.mcp.chatgpt.allow"),
            ],
          },
          { text: t("docs.mcp.chatgpt.plans") },
        ],
      },
      {
        id: "cursor",
        title: t("docs.mcp.cursor.title"),
        blocks: [
          { text: t("docs.mcp.cursor.file") },
          { code: json({ mcpServers: { askmystuff: { url: MCP_URL } } }) },
          { text: t("docs.mcp.cursor.signIn") },
        ],
      },
      {
        id: "vs-code",
        title: t("docs.mcp.vscode.title"),
        blocks: [
          { text: t("docs.mcp.vscode.run") },
          { text: t("docs.mcp.vscode.file") },
          { code: server() },
        ],
      },
      {
        id: "key",
        title: t("docs.mcp.key.title"),
        blocks: [
          { text: t("docs.mcp.key.text") },
          { steps: [t("docs.mcp.key.make"), t("docs.mcp.key.choose"), t("docs.mcp.key.header")] },
          { code: server({ headers: { Authorization: "Bearer YOUR_KEY" } }) },
          { text: t("docs.mcp.key.test") },
          {
            code: [
              `curl ${MCP_URL} \\`,
              `  -H "Authorization: Bearer YOUR_KEY" \\`,
              `  -H "Content-Type: application/json" \\`,
              `  -H "Accept: application/json, text/event-stream" \\`,
              `  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
            ].join("\n"),
          },
          { text: t("docs.mcp.key.safe") },
        ],
      },
      {
        id: "tools",
        title: t("docs.mcp.tools.title"),
        blocks: [
          { text: t("docs.mcp.tools.text") },
          {
            terms: MCP_TOOLS.map((name) => ({
              name,
              text: t(`docs.mcp.tools.${name}`),
              code: true,
            })),
          },
        ],
      },
      {
        id: "access",
        title: t("docs.mcp.sees.title"),
        blocks: (["files", "chats", "never", "goes"] as const).map((line) => ({
          text: t(`docs.mcp.sees.${line}`),
        })),
      },
      {
        id: "disconnect",
        title: t("docs.mcp.off.title"),
        blocks: [{ text: t("docs.mcp.off.text") }, { text: t("docs.mcp.off.password") }],
      },
      {
        id: "limits",
        title: t("docs.mcp.limits.title"),
        blocks: [
          {
            list: [
              t("docs.mcp.limits.calls", { calls, searches }),
              t("docs.mcp.limits.ask", { asks }),
              t("docs.mcp.limits.connections", { apps, keys }),
              t("docs.mcp.limits.unused", { days }),
            ],
          },
        ],
      },
      {
        id: "problems",
        title: t("docs.mcp.trouble.title"),
        blocks: [{ terms: mcpProblems(t) }],
      },
    ],
  };
}

const mcpProblems = (t: AllWords) => [
  {
    name: t("docs.mcp.trouble.slow.question"),
    text: t("docs.mcp.trouble.slow.answer"),
  },
  {
    name: t("docs.mcp.trouble.again.question"),
    text: t("docs.mcp.trouble.again.answer", { days: MCP_LIMITS.days }),
  },
  {
    name: t("docs.mcp.trouble.missing.question"),
    text: t("docs.mcp.trouble.missing.answer"),
  },
  {
    name: t("docs.mcp.trouble.chats.question"),
    text: t("docs.mcp.trouble.chats.answer"),
  },
  {
    name: t("docs.mcp.trouble.header.question"),
    text: t("docs.mcp.trouble.header.answer"),
  },
];

/** Every guide, for the page /docs, its Markdown version and llms.txt. */
export const guides = (t: AllWords) => [
  { href: "/docs/mcp", title: t("docs.mcp.title"), text: t("docs.mcp.card") },
  {
    href: "/docs/own-domain",
    title: t("ownDomainGuide.title"),
    text: t("docs.ownDomain"),
  },
];
