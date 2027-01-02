# Connect your keys

Copy `.env.example` to `.env` in the main folder, fill in what you have, and restart the API. Each
part works by itself, so you can add them one at a time. Never commit `.env`. Git already ignores it.
Online, the same names go into the settings of the host. [Every setting](settings.md) lists all of them.

| What | Without it | With it |
|---|---|---|
| Gemini | Answers are sentences quoted from the files | Written answers, search by meaning, scanned PDFs, photos, descriptions of pictures |
| MegaSeek | Only Gemini writes answers | People can choose DeepSeek V4.1 Flash in a chat, and it is a backup for connected apps (MCP) |
| Groq | Nothing to fall back on | A second AI when Gemini is busy or over its limit |
| Supabase database | Postgres in Docker | A hosted database |
| Supabase storage | Files on the local disk | Files in a private bucket |
| Google | Email and password only | "Continue with Google" |
| Secret key | Two-step login with passkeys only | Authenticator apps too |
| Custom Domain API or Caddy | Shared chats open at the website's address only | People can connect a domain of their own for them |
| SMTP | Nobody has to verify an email. Reset links are printed in the API log | Codes at sign-up, reset links and security notices arrive by email |

The tests of this project use stand-ins for these services. Do the check at the end of each part to see that
yours works.

## Gemini

1. Create a key at https://aistudio.google.com/apikey
2. Set `GEMINI_API_KEY`.
3. Check: Settings shows "Google Gemini", and a new question gets a written answer.

Choose "Process again" on files you uploaded earlier. Their search index was made without Gemini, so
they cannot be searched by meaning until then.

If Google renames a model, change it in `backend/app/agent/model_order.py`, `UTILITY_MODEL` or `EMBED_MODEL`. A different
`EMBED_MODEL` must be able to return 768 numbers, and every file must be processed again.

## MegaSeek (DeepSeek)

1. Make a key at MegaSeek.dev and set `MEGASEEK_API_KEY`. `GEMINI_API_KEY` must be set too, because reading
   files, search and titles stay with Gemini.
2. Check: the question box shows the name of the AI. Choose "DeepSeek V4.1 Flash" and ask. The same name stands
   under the answer.

When MegaSeek fails, it is asked three times in one answer, for up to 20 seconds each. After that Gemini goes
on, and its name stands under the answer. The log has a line "model failed" for each try.

The key allows 10 requests in a minute and 3 at once, for all users together. One answer needs two to four. The API
keeps to this with a queue (`app/agent/queue.py`): an answer waits up to 25 seconds for its turn, and the reader
sees that the AI is busy. After that Gemini answers. If your key allows more, change the numbers of `_megaseek` in
`app/agent/models.py`. The queue is in memory, so run the API as one process.

## Groq

1. Create a key at https://console.groq.com
2. Set `GROQ_API_KEY`. It is used only when Gemini answers with a quota or server
   error, or does not answer.

## Supabase database

1. Create a project at https://supabase.com
2. Open Connect and copy the **session pooler** address. The direct address needs IPv6.
3. Set `DATABASE_URL` to it, with your database password filled in.
4. Create the tables: `cd backend && uv run alembic upgrade head`
5. Check: http://localhost:8000/api/v1/health says `"status":"ok"`.

Docker Compose reads `DATABASE_URL` from the root `.env` and uses local Postgres when it is empty.
After setting the URL, run `docker compose up -d --no-build --force-recreate --wait api` from the
repository root. The API applies migrations on startup. Existing local database records stay in
the local Docker volume until you migrate them.

## Supabase storage

1. In Storage, create a **private** bucket named `documents`.
2. Set `SUPABASE_URL` (like `https://abcd.supabase.co`) and `SUPABASE_SECRET_KEY` (starts with
   `sb_secret_`). The secret key opens everything in the project: only the API may have it.
3. Check: upload a file and see it appear in the bucket, then delete it and see it go.

Files that were already on the local disk are not moved.

## Google sign-in

1. In https://console.cloud.google.com open "APIs & Services", set up the consent screen, then create
   an OAuth client of type **Web application**.
2. Add this redirect address, and one more for your real domain:
   `http://localhost:3000/api/v1/auth/google/callback`
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. Check: the sign-in page shows "Continue with Google".

If someone already has an account with the same email, Google sign-in opens that account. If its email
was never verified, its old password stops working, which keeps strangers out.

## Secret key

It encrypts the keys that authenticator apps share with this server.

1. Make one: `openssl rand -base64 32`
2. Set `SECRET_KEY` and restart the API. On Render the blueprint does this by itself.
3. Check: Settings, Security shows "Authenticator app".

Keep a copy, and do not change it. With another key, the apps people have set up stop working. They get in
with a passkey or a backup code and set the app up again. See
[Two-step login](../features/accounts.md#two-step-login).

Passkeys need no key. They belong to the host in `WEB_URL`: move the site to another host and people have
to add them again.

## People's own domains

Two ways, each with a guide of its own: [Custom Domain API](../own-domains/custom-domain-api.md), which is free for 25
domains, or [a server of your own with Caddy](../own-domains/caddy.md). [Which one to take](../own-domains/README.md).

## Email

Any SMTP service works. Set `SMTP_HOST`, `SMTP_PORT` (587), `SMTP_USER`, `SMTP_PASSWORD` and
`SMTP_FROM`. The last one can hold a name too: `Your name <hello@example.com>`.
Without one, people see "AskMyStuff" as the sender.

Check with "Forgot it?" on the sign-in page, then sign up with another address of yours: the site asks
for the code from the email. If the mail server refuses an email, the API log says "email not sent" and
the new account works without a code. What people see is described in
[Accounts](../features/accounts.md#verifying-an-email).

## Your Feedback page

Make your account first, then set `ADMIN_EMAILS` to its email and restart the API. "Feedback" shows up in
your account menu. After that nobody can sign up with that address and a password.
