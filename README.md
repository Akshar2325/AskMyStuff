# AskMyStuff

A chatbot that answers questions **only from the files you upload**. Every claim links to the exact
sentence it came from. When your files don't cover something, it says so.

![A chat about a rental agreement with the source sentence highlighted](frontend/public/screenshots/wide.png)

## Start it

You need [Docker](https://docs.docker.com/get-docker/). No API keys are needed.

```bash
git clone <this repository> askmystuff
cd askmystuff
docker compose up --build
```

Open **http://localhost:3000**, create an account and add a file. The first start takes a few
minutes because it downloads everything. Press Ctrl+C to stop it. Your data stays.

For a demo account with three sample files, run this once in a second terminal:

```bash
docker compose exec api python -m app.seed    # demo@askmystuff.app / demo-password
```

## Get real AI answers

Without a key the app runs in **offline mode**: it finds matching sentences and quotes them. For
written answers, get a free [Gemini API key](https://aistudio.google.com/apikey), then:

```bash
cp .env.example .env      # put the key after GEMINI_API_KEY=
docker compose up -d      # restarts the API with the key
```

Choose "Process again" on files you uploaded before. On Google's free tier, Google can use what you
send to improve its products, so keep private documents out.

## Read more

| You want to | Go to |
|---|---|
| Change the code | [Work on the code](docs/guide/develop.md) |
| Connect Gemini, Supabase, Google sign-in or email | [Connect your keys](docs/guide/connect-keys.md) |
| Put it online | [Deploy](docs/guide/deploy.md) |
| Know what each feature does | [Features](docs/guide/features/README.md) |
| Fix a problem | [Troubleshooting](docs/guide/troubleshooting.md) |
| Let an AI agent work on it | [AGENTS.md](AGENTS.md) |

Built with Next.js, FastAPI, Pydantic AI and Postgres with pgvector.
