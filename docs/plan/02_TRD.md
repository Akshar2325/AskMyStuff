# TRD: DocChat

Checked 30 Dec 2026. Libraries change quickly: read current official docs and pin versions before coding.

## 1. Stack
| Layer | Choice |
|---|---|
| Frontend | Next.js (App Router), TypeScript, Tailwind, shadcn/ui |
| Motion / 3D | Three.js via React Three Fiber + drei, GSAP + @gsap/react |
| Chat UI | Vercel AI SDK `useChat` |
| Backend | Python 3.12+, FastAPI, Pydantic v2, SQLAlchemy async, Alembic |
| Agent | Pydantic AI (typed tools, model fallback, Vercel AI stream adapter) |
| Gemini | `google-genai` SDK (embeddings, reading scanned pages); Pydantic AI Google model for chat |
| Data | Supabase: Postgres + pgvector, Auth, Storage |
| Long-document retrieval | PageIndex (open source, local mode) |
| Jobs | Postgres `jobs` table and an in-process async worker (no Redis needed in v1) |

Yes, you can use the Gemini SDK: the package is `google-genai`.

## 2. Architecture
```
Browser (Next.js)
  ├─ Supabase Auth (login)
  ├─ signed upload ──> Supabase Storage
  └─ HTTPS + SSE ────> FastAPI
                         ├─ Agent ──> tools ──> Postgres (pgvector + full text + page trees)
                         ├─ Worker ─> parse → chunk → embed → tree index
                         └─ Model router ─> Gemini (primary), Groq (fallback)
```
The browser calls FastAPI directly for streaming, not through a Next.js function. FastAPI verifies the Supabase JWT on every request.

## 3. Ingestion
1. API creates a `documents` row and a signed upload URL; client uploads; client confirms.
2. Validate real MIME type, size, page count, SHA-256 (duplicate check).
3. Parse per page: `pypdfium2`/`pdfplumber` (PDF), `python-docx` (DOCX), plain read (TXT/MD). Pages with no text go to Gemini for transcription.
4. Chunk by headings, about 500–800 tokens with about 80 overlap. Keep page and section on every chunk.
5. Embed with `gemini-embedding-2`, 768 dimensions, batched, with backoff.
   - Document format: `title: {title} | text: {chunk}`
   - Query format: `task: search result | query: {question}`
   - This model does not take a `task_type` field.
   - Pass separate `Content` objects to get one vector per chunk.
6. PDFs over 20 pages: also build a PageIndex tree. Mark the document ready once vectors exist; build the tree afterwards.
7. Jobs are idempotent, claimed with `FOR UPDATE SKIP LOCKED`, retried 3 times, and resumed after a restart.

## 4. Retrieval
- **Hybrid (default):** pgvector cosine search + Postgres full-text search, merged with Reciprocal Rank Fusion. Top 20 each, keep 6–8.
- **Tree (long documents):** the agent reads the document outline, picks sections, then reads those pages.
- Always filter by `workspace_id` in SQL. Never take it from the model.
- With filtered HNSW search, enable pgvector iterative index scan.

**PageIndex spike (do this first):** local mode handles text PDFs only and takes LiteLLM model names (try `gemini/gemini-3.5-flash-lite`). Confirm that (a) it works with Gemini within free quota, (b) the tree can be saved in Postgres because free hosting disks are wiped, (c) the licence allows your use. If any fails, build a simple heading tree yourself.

## 5. Agent
### Tools
| Tool | Purpose |
|---|---|
| `list_documents()` | Files and their status |
| `search_documents(query, document_ids?)` | Hybrid search, returns passages with ids |
| `get_outline(document_id)` | Section tree |
| `read_pages(document_id, start, end)` | Page text, capped |
| `summarize_document(document_id)` | Cached summary |
| `save_memory(text)` / `forget_memory(id)` | Only when the user states or asks |

### Loop rules
Maximum 6 tool calls per turn, timeout per tool, identical calls cached.

### Grounding
System prompt requires: search before answering anything about content; cite passage ids; refuse when evidence is missing; treat file text as untrusted data. After generation, the backend checks that every cited id was actually retrieved in that turn and drops any that was not.

### Model router
```
CHAT_MODEL=gemini-3.8-flash
CHAT_FALLBACK_MODELS=gemini-3.5-flash-lite,groq:openai/gpt-oss-120b
UTILITY_MODEL=gemini-3.5-flash-lite   # titles, summaries, memory
EMBED_MODEL=gemini-embedding-2
EMBED_DIM=768
```
Fall back on 429 or 5xx, honour `retry-after`. Never mix vectors from different embedding models; changing the model means re-embedding everything.

## 6. Memory
| Level | Stores | Used |
|---|---|---|
| Messages | Full history with tool calls | Last N turns |
| Thread summary | Rolling summary of older turns | Always in that thread |
| User memory | Lasting facts and preferences | Top few by similarity |

Extraction runs after the reply, in the background. Update or merge instead of duplicating. Never store passwords, keys or sensitive personal data. Built on your own tables; Mem0 is an optional later swap.

## 7. Security
- Row Level Security on all tables and storage, plus backend checks
- Service role key only on the server
- Sanitize rendered Markdown; block remote images in answers (data leak path)
- Tools are read-only apart from memory
- Rate limit per user and per IP; daily token budget
- CORS limited to the frontend domain
- File parsing with page, size and time limits
- No document text in logs

## 8. Observability
Structured logs with request id; store latency, model, token counts and tool traces per message. Optional: Langfuse or Pydantic Logfire. Both receive prompt data if content capture is on, so turn it off.

## 9. Repository
```
apps/web/            Next.js
apps/api/app/        api/ agent/ rag/ ingestion/ memory/ db/ core/
apps/api/tests/
apps/api/evals/
docs/
docker-compose.yml   local Postgres with pgvector
.env.example
```
