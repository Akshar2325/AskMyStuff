# Map for coding agents

Read this page, then only the page for the part you will change.

| Page | Read it when |
|---|---|
| [backend.md](backend.md) | You change the API, search, the agent, uploads or the database |
| [frontend.md](frontend.md) | You change a page, a component or public text |
| [flows.md](flows.md) | You need to know what calls what, from click to database and back |
| [recipes.md](recipes.md) | You add an endpoint, tool, table, page, setting or file type |

`AGENTS.md` in the main folder has the rules. `frontend/AGENTS.md` adds rules for Next.js, whose
version here is newer than most training data. `docs/01` to `06` are the original plan. Where they
differ from the code, the code is right.

## Shape of the system

```
browser ── Next.js :3000 ── rewrite /api/v1/* ── FastAPI :8000 ── Postgres + pgvector :5433
                                                    │  └─ worker (same process) reads new files
                                                    ├─ file storage: local disk or Supabase
                                                    └─ AI: Gemini, then Groq, or the offline model
```

- The browser only talks to the website's address, so the session cookie is first-party.
- The API is one process on purpose. The worker, the rate limits and the wake-up signal are in memory.
- With no `GEMINI_API_KEY`, `agent/offline.py` and a local embedder replace the AI. The rest of the
  path is the same. All tests run this way.

## Where to look

| Question | File |
|---|---|
| Why did it cite, or refuse? | `backend/app/agent/grounding.py`, `agent/agent.py` (RULES) |
| Why did search return this? | `backend/app/rag/search.py` |
| Why is the offline answer odd? | `backend/app/agent/offline.py` |
| Why did a file fail? | `backend/app/ingestion/worker.py`, `ingestion/parse.py` |
| Which files may a chat see? | `chat_scope` in `backend/app/api/threads.py` |
| Who is signed in? | `get_current` in `backend/app/api/deps.py` |
| Every setting | `backend/app/core/config.py` |
| Every table | `backend/app/db/models.py` |
| Every request the site makes | `frontend/lib/queries.ts`, `frontend/lib/api.ts` |
| All public words | `frontend/lib/content.ts` |
| Colors, type, motion | `frontend/app/design-tokens.css`, `frontend/app/globals.css` |
