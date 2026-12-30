# Work on the code

You need Docker, [uv](https://docs.astral.sh/uv/), Node 24, pnpm and Chrome (for the browser tests).

## Run it with live reload

If the Docker version is running, stop it first with `docker compose down`. It uses the same ports.

```bash
docker compose up -d --wait db       # only the database, on port 5433
```

Terminal 1, the API:

```bash
cd backend
uv sync
uv run alembic upgrade head          # creates or updates the tables
uv run python -m app.seed            # optional: demo account with three sample files
uv run uvicorn app.main:app --port 8000 --reload
```

Terminal 2, the website:

```bash
cd frontend
pnpm install
pnpm dev                             # http://localhost:3000
```

API docs you can click through: http://localhost:8000/docs

## Check your change

```bash
# once: the backend tests use their own database
docker compose exec db createdb -U askmystuff askmystuff_test

cd backend
uv run ruff check . && uv run ruff format --check . && uv run pytest

cd frontend
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test

# browser tests: with the API running, and the site from a production build on port 3000
pnpm build && pnpm start             # in one terminal
pnpm test:e2e                        # in another
```

The tests need no keys and never use AI quota. `.github/workflows/ci.yml` runs all of them on every
push and pull request.

## Measure answer quality

```bash
cd backend
uv run python -m evals.run                          # the questions it was tuned on
uv run python -m evals.run questions_heldout.json   # everyday wording it was not tuned on
```

Run both before and after a change to search or to answers.

## Change the database

1. Edit `backend/app/db/models.py`.
2. `uv run alembic revision --autogenerate -m "what changed"`, then read and tidy the new file.
3. Turn on row level security for a new table, as `0002_projects.py` does.
4. `uv run alembic upgrade head`, then `uv run alembic check` must find nothing.
