# AskMyStuff

A chatbot that answers questions **only from the files a user uploads**. Every claim links to the
exact sentence it came from, and when the files do not cover something, it says so.

## Run it

You need Docker, [uv](https://docs.astral.sh/uv/), Node 24 and pnpm. No API keys are needed.

```bash
docker compose up -d --wait          # Postgres with pgvector on port 5433

cd backend                           # terminal 1
uv sync
uv run alembic upgrade head
uv run python -m app.seed            # optional demo account with three sample files
uv run uvicorn app.main:app --port 8000

cd frontend                          # terminal 2
pnpm install
pnpm dev                             # http://localhost:3000
```

Demo account: `demo@askmystuff.app`, password `demo-password`.

## Add AI keys

Without a key the app runs in **offline mode**: search, sources and refusals work, but answers are
sentences quoted from the files, matched by keywords. It misses questions that use other words.

To use Gemini, copy `.env.example` to `.env`, set `GEMINI_API_KEY` (and `GROQ_API_KEY` as a backup),
and restart the API. Then choose "Process again" on files you already uploaded, because their
search index was made without Gemini.

Google can use content sent on the free Gemini tier to improve its products. Do not upload private
or client documents on it.

## Checks

```bash
# once: the tests use their own database
docker compose exec db createdb -U askmystuff askmystuff_test

cd backend
uv run ruff check . && uv run pytest
uv run python -m evals.run                          # answer quality, tuning set
uv run python -m evals.run questions_heldout.json   # answer quality, everyday wording

cd frontend
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm test:e2e                        # needs Chrome and both servers running
```

`.github/workflows/ci.yml` runs the same checks on GitHub, except the answer quality runs.

## Where things are

| Path | What it holds |
|---|---|
| `backend/app/ingestion` | Reads files, splits them into passages, builds outlines |
| `backend/app/rag` | Embeddings and hybrid search (meaning and words) |
| `backend/app/agent` | The agent, its tools, offline mode and the citation check |
| `backend/app/api` | Endpoints |
| `frontend/app` | Pages |
| `frontend/components` | Landing page, app and shared UI parts |
| `frontend/DESIGN.md` | Design system, with our changes on top |
| `docs/` | The original specification |

## What differs from the docs

- **Sign-in and storage are local**, because there is no Supabase account yet. Google sign-in is
  not built.
- **The PageIndex library is not used.** It needs a model key and keeps its data on disk. The app
  builds its own section outline and stores it in Postgres.
- Folders are `frontend/` and `backend/`.

## Before going online

1. Test with a real Gemini key. That code is written but has never run against the live service.
2. Move file storage off the local disk (`backend/app/storage.py`), since free hosts wipe it.
3. Set `COOKIE_SECURE=true` and the `SMTP_*` settings. Without SMTP, password reset links are only
   printed in the API log.
