# Data model and API

## Tables
All user data carries `workspace_id` (one personal workspace per user in v1, so teams can be added later).

| Table | Key columns |
|---|---|
| `workspaces` | id, owner_id, name |
| `documents` | id, workspace_id, name, mime, size, sha256, storage_path, pages, status, error, summary, created_at |
| `chunks` | id, document_id, workspace_id, seq, page_start, page_end, section, content, tsv (generated), embedding halfvec(768), embed_model |
| `doc_trees` | document_id, tree jsonb |
| `jobs` | id, document_id, type, status, attempts, run_after, error |
| `threads` | id, workspace_id, title, summary, scope_document_ids |
| `messages` | id, thread_id, role, parts jsonb, citations jsonb, model, tokens_in, tokens_out, latency_ms |
| `tool_calls` | id, message_id, name, args jsonb, result_preview, status, duration_ms |
| `memories` | id, user_id, content, embedding, source_message_id, updated_at |
| `usage_daily` | user_id, date, requests, tokens |
| `feedback` | message_id, rating, note |

Indexes: HNSW on `chunks.embedding` (`halfvec_cosine_ops`), GIN on `tsv`, B-tree on `workspace_id` and `document_id`. Foreign keys cascade on delete.

## Endpoints (`/api/v1`, Bearer JWT)
| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness and database ping (no auth) |
| POST | `/documents/upload-url` | Create record and signed URL |
| POST | `/documents/{id}/complete` | Queue processing |
| GET | `/documents`, `/documents/{id}` | List, status |
| PATCH / DELETE | `/documents/{id}` | Rename, delete |
| POST | `/documents/{id}/retry` | Re-process |
| GET | `/documents/{id}/passages/{chunk_id}` | Open a citation |
| POST / GET | `/threads` | Create, list |
| GET / DELETE | `/threads/{id}` | History, delete |
| POST | `/chat` | Streaming chat (Vercel AI data stream) |
| GET / PATCH / DELETE | `/memories`, `/memories/{id}` | Manage memory |
| POST | `/feedback` | Rate an answer |
| DELETE | `/account` | Delete all user data |

Errors: `{ "error": { "code": "...", "message": "..." } }`.

## Stream events
Use Pydantic AI's `VercelAIAdapter` so text, tool call, tool result and error events reach `useChat` directly. Set its SDK version to match the frontend (the default targets v5). Send citations as data chunks.

## Environment variables
```
# web
NEXT_PUBLIC_API_URL=
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
# api
DATABASE_URL=
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
GEMINI_API_KEY=
GROQ_API_KEY=
CORS_ORIGINS=
CHAT_MODEL=
CHAT_FALLBACK_MODELS=
UTILITY_MODEL=
EMBED_MODEL=
EMBED_DIM=768
```
