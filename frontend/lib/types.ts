import type { UIMessage } from "ai";

export type Account = {
  id: string;
  email: string;
  name: string;
  memory_enabled: boolean;
  /** The AI may add a note by itself after an answer. */
  memory_auto: boolean;
  onboarded: boolean;
  /** False for people who only sign in with Google. */
  has_password: boolean;
  ai_mode: "gemini" | "offline";
  /** Which AI can write answers. The first is the default. Empty in offline mode. */
  chat_models: string[];
  /** Listed in ADMIN_EMAILS. Only decides if the link to Feedback shows. */
  is_admin: boolean;
  /** True from sign-up until the address is verified. The API then allows little else. */
  email_check_due: boolean;
};

export type FileStatus = "uploaded" | "parsing" | "indexing" | "ready" | "failed";

export type StoredFile = {
  id: string;
  name: string;
  /** The project this file belongs to, or null. */
  project_id: string | null;
  mime: string;
  size: number;
  pages: number | null;
  status: FileStatus;
  error: string | null;
  created_at: string;
};

export type OutlineNode = {
  title: string;
  page_start: number;
  page_end: number;
  children: OutlineNode[];
  /** Only for the sheets of a table. */
  columns?: string[];
  rows?: number;
};

export type FileDetail = StoredFile & {
  outline: OutlineNode[];
  passages: number;
  summary: string | null;
  figures: FileFigure[];
  /** True while pictures are still being looked at. The text of the file is ready before that. */
  figures_waiting: boolean;
};

export type Citation = {
  id: string;
  number: number;
  document_id: string;
  chunk_id: string;
  document_name: string;
  page_start: number | null;
  page_end: number | null;
  section: string | null;
  /** The sentences that prove the claims. Empty when the answer sums up the whole passage. */
  quotes: string[];
  /** True for the only source of an answer if it hardly matches it. Missing in older answers. */
  weak?: boolean;
  /** Set when the source is a picture in the file, or a photo. */
  figure?: Figure;
  /** The rows that a total used, when it did not use every row of the passage. */
  rows?: number[];
};

export type Passage = {
  chunk_id: string;
  document_id: string;
  document_name: string;
  page_start: number | null;
  page_end: number | null;
  section: string | null;
  content: string;
  before: string | null;
  after: string | null;
  /** The rows of a sheet, one for each line of the content. */
  table: PassageTable | null;
  figure: Figure | null;
};

export type Rating = "up" | "down" | null;

export type AnswerData = {
  /** The checked text. Sent with a live answer, where it replaces the streamed words. */
  text?: string;
  messageId: string;
  citations: Citation[];
  model: string | null;
  latencyMs: number | null;
  rating: Rating;
  files: MadeFile[];
};

export type ToolData = {
  toolCallId: string;
  status: "done" | "failed";
  preview: string;
  durationMs: number;
};

/** Why an answer is missing or incomplete, in words for the reader. */
export type FailedData = { message: string };

export type ChatMessage = UIMessage<
  unknown,
  {
    answer: AnswerData;
    tool: ToolData;
    failed: FailedData;
    waiting: object;
    "follow-ups": string[];
    file: MadeFile;
    memory: MemoryChange[];
  }
>;

export type ThreadSummary = {
  id: string;
  title: string;
  project_id: string | null;
  document_ids: string[];
  pinned: boolean;
  updated_at: string;
};

/** A chat that has the searched words. The snippet is null when only the title has them. */
export type FoundChat = ThreadSummary & { snippet: string | null };

export type Thread = ThreadSummary & { messages: ChatMessage[] };

export type Project = {
  id: string;
  name: string;
  created_at: string;
  files: number;
  chats: number;
};

export type Used = { used: number; limit: number };
export type Usage = { questions: Used; tokens: Used; files: Used; resets_at: string };

export type FeedbackReport = {
  models: { model: string | null; up: number; down: number; latency_ms: number }[];
  ratings: {
    rating: "up" | "down";
    note: string | null;
    model: string | null;
    latency_ms: number | null;
    created_at: string;
    sources: number;
    steps: number;
  }[];
};

export type Memory = {
  id: string;
  /** About the person, or a short note of what was worked on. */
  kind: "about" | "work";
  content: string;
  /** False once the person has written or edited it. */
  by_ai: boolean;
  updated_at: string;
};

/** An account that waits for its email check, and when it may ask for the next email. */
export type EmailCheck = {
  due: boolean;
  email: string;
  resend_in: number;
  /** False when too many emails went to the address, so none was sent for this account. */
  sent: boolean;
  expired: boolean;
};

/** What the second step of a sign-in can ask for. A backup code always works too. */
export type SecondStep = { passkey: boolean; app: boolean };

/** What a password can lead to: signed in, one more step, or a new password after a backup code. */
export type SignInAnswer = Account | { second_step: SecondStep } | { new_password: true };

export type Passkey = {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
};

export type Security = {
  /** Two-step login is on as soon as there is one method. */
  on: boolean;
  /** False when the server has no SECRET_KEY. */
  app_offered: boolean;
  /** `works` is false when the server lost the key that its secret was encrypted with. */
  app: { created_at: string; works: boolean } | null;
  passkeys: Passkey[];
  backup_codes_left: number;
};

/** The link of a chat, for its owner. */
export type Share = {
  thread_id: string;
  title: string;
  url: string;
  created_at: string;
  /** When the copy behind the link was made. */
  updated_at: string;
  /** The same chat on the owner's domain, while that works. */
  own: { host: string; url: string; name: string | null } | null;
};

/** Outdated when the chat has changed since the copy was made. */
export type OwnShare = Share & { outdated: boolean };

export type SharedSource = Omit<Citation, "id" | "document_id" | "chunk_id">;
export type SharedMessage =
  { role: "user"; text: string } | { role: "assistant"; text: string; sources: SharedSource[] };

/** What everyone with the link gets. */
export type SharedChat = {
  title: string;
  shared_at: string;
  messages: SharedMessage[];
  /** Only on the domain of its owner. */
  look?: ShareLook;
};

/** Whoever may choose a new password without the old one, after a backup code or "This wasn't me". */
export type NewPasswordCheck = {
  has_password: boolean;
  signs_in: boolean;
  /** Changes from before the one that was taken back, whose emails still have a working button. */
  older_changes: number;
};

export const ACCENTS = ["yellow", "mint", "peach", "blue"] as const;
export type Accent = (typeof ACCENTS)[number];

/** How shared chats look on the domain of their owner. The pictures are paths on this website. */
export type ShareLook = {
  name: string | null;
  /** The colour of the highlighter. */
  accent: Accent;
  logo: string | null;
  preview: string | null;
};
export type LookPicture = "logo" | "preview";

export type DnsRecord = {
  type: "A" | "AAAA" | "CNAME" | "TXT";
  /** Only the part before the domain, or "@" for the domain itself. */
  host: string;
  name: string;
  value: string;
  found: boolean;
};

/** A way to connect a domain: Custom Domain API, or a server of this website with Caddy. */
export type DomainProvider = { id: "hosted" | "caddy"; used: number; limit: number };

export type OwnDomain = {
  name: string;
  provider: DomainProvider["id"];
  /** "securing": DNS is right, and the certificate is being made. "broken": it worked before. */
  status: "waiting" | "securing" | "working" | "broken";
  records: DnsRecord[];
  checked_at: string;
  /** When it is taken off by itself, if it does not start to work. */
  kept_until: string | null;
};

export type OwnDomainSettings = {
  /** False when this server cannot connect domains. */
  offered: boolean;
  domain: OwnDomain | null;
  /** The ways that are on. */
  providers: DomainProvider[];
  look: ShareLook;
};

/** A file the AI made in a chat. `contains` has the names of the files in a ZIP. */
export type MadeFile = {
  id: string;
  name: string;
  size: number;
  contains: string[];
  /** True for one that made room for newer files. */
  gone?: boolean;
};
/** One line that the AI added, changed or removed while answering, or right after it. */
export type MemoryChange = {
  action: "added" | "changed" | "removed";
  /** The id of the line in memory. */
  id: string;
  kind: Memory["kind"];
  text: string | null;
  old_text: string | null;
  undone?: boolean;
};

/** A picture or a diagram inside a file. One that is text has no size and no image. */
export type Figure = {
  id: string;
  width: number | null;
  height: number | null;
  caption: string | null;
  mermaid?: string;
};
export type FileFigure = Figure & { page: number | null; description: string | null };

export type PassageTable = {
  /** Null for the rows above the names of the columns. */
  header: string[] | null;
  rows: { number: number; cells: string[] }[];
};

/** What an app or a key may do over MCP. */
export type McpScope = "files:read" | "chats:read" | "ask";

export type Connection = {
  id: string;
  kind: "app" | "key";
  name: string;
  /** Where an app was sent back to, such as claude.ai. Empty for a key. */
  place: string | null;
  scopes: McpScope[];
  /** The last characters of a key. */
  hint: string | null;
  created_at: string;
  last_used_at: string | null;
  /** Only for a key. An app stays connected as long as it is used. */
  expires_at: string | null;
};

export type Connections = { url: string; max_keys: number; connections: Connection[] };

/** An app that asks for access. */
export type ConnectWish = {
  /** What the app calls itself. */
  name: string;
  /** The site its description comes from, or null if it only told us. */
  website: string | null;
  place: string;
  on_this_computer: boolean;
  scopes: McpScope[];
  /** Set when the app asked in a way that is refused. `back` then leads to it with the reason. */
  problem: string | null;
  back: string | null;
};
