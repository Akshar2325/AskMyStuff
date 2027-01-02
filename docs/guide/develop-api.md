# Work on the API

You need Docker and [uv](https://docs.astral.sh/uv/).

## Run it with live reload

If the Docker version is running, stop it first with `docker compose down`. It uses the same ports.

```bash
docker compose up -d --wait db       # only the database, on port 5433
cd backend
uv sync
uv run alembic upgrade head          # creates or updates the tables
uv run python -m app.seed            # optional: demo account with three sample files
uv run uvicorn app.main:app --port 8000 --reload
```

API docs you can click through: http://localhost:8000/docs. To see it with the website, follow
[Work on the website](develop-website.md) in a second terminal.

## Check your change

```bash
# once: the tests use their own database
docker compose exec db createdb -U askmystuff askmystuff_test

cd backend
uv run ruff check . && uv run ruff format --check . && uv run pytest && uv run alembic check
```

The tests need no keys and never use AI quota. `.github/workflows/ci.yml` runs them on every push to
`main` and every pull request. CodeRabbit also reviews pull requests into `main`, by the rules in `.coderabbit.yaml`.

## Measure answer quality

```bash
uv run python -m evals.run                          # the questions it was tuned on
uv run python -m evals.run questions_heldout.json   # everyday wording it was not tuned on
```

Run both before and after a change to search or to answers. After a change to which line is marked, or to
which source is called weak, run this too. It needs no database:

```bash
uv run python -m evals.claims                       # lines and weak sources, for both sets of claims
```

## Change the database

1. Edit `app/db/models.py`.
2. `uv run alembic revision --autogenerate -m "what changed"`, then read and tidy the new file.
3. Turn on row level security for a new table, as `0002_projects.py` does.
4. `uv run alembic upgrade head`, then `uv run alembic check` must find nothing.

The old API still runs while a deploy changes the tables, so a new column needs a default or must allow
null. A change waits at most 5 seconds for a table that is in use, lets the other queries through and tries
again, five times (`migrations/env.py`).
