# Connect your keys

Copy `.env.example` to `.env` in the main folder, fill in what you have, and restart the API. Each
part works by itself, so you can add them one at a time. Never commit `.env`. Git already ignores it.

| What | Without it | With it |
|---|---|---|
| Gemini | Answers are sentences quoted from the files | Written answers, search by meaning, scanned PDFs, photos, descriptions of pictures |
| MegaSeek | Only Gemini writes answers | People can choose DeepSeek V4.1 Flash in a chat |
| Groq | Nothing to fall back on | A second AI when Gemini is busy or over its limit |
| Supabase database | Postgres in Docker | A hosted database |
| Supabase storage | Files on the local disk | Files in a private bucket |
| Google | Email and password only | "Continue with Google" |
| Secret key | Two-step login with passkeys only | Authenticator apps too |
| Vercel | Shared chats open at the website's address only | People can connect a domain of their own for them |
| SMTP | Nobody has to verify an email. Reset links are printed in the API log | Codes at sign-up, reset links and security notices arrive by email |

> **Not tried yet:** the code for Gemini, Groq, Supabase Storage and Google sign-in is tested against
> stand-ins, not the real services. Do the check at the end of each part.

## Gemini

1. Create a key at https://aistudio.google.com/apikey
2. Set `GEMINI_API_KEY`.
3. Check: Settings shows "Google Gemini", and a new question gets a written answer.

Choose "Process again" on files you uploaded earlier. Their search index was made without Gemini, so
they cannot be searched by meaning until then.

If Google renames a model, change `CHAT_MODEL`, `UTILITY_MODEL` or `EMBED_MODEL`. A different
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

## Vercel, for people's own domains

With this, Settings offers "Your own domain": people show their shared chats at an address of theirs
([what they see](../features/sharing.md#on-a-domain-of-ones-own)). It only works for a website that runs at
Vercel, because Vercel attaches each domain to it and makes the certificate.

1. In Vercel, open the project of the website, then Settings, General. Copy the **Project ID** (`prj_…`)
   into `VERCEL_PROJECT_ID`.
2. Make a token at https://vercel.com/account/tokens. Under Scope choose the team and then **only this
   project**. Choose an expiry date and write it down: after it, nobody can connect a domain any more. Put
   the token into `VERCEL_TOKEN`. Only the API may have it.
3. Try the token before you use it. Both must answer with JSON that has no `"error"` in it:

   ```bash
   curl -H "Authorization: Bearer $VERCEL_TOKEN" "https://api.vercel.com/v9/projects/$VERCEL_PROJECT_ID/domains"
   curl -H "Authorization: Bearer $VERCEL_TOKEN" "https://api.vercel.com/v6/domains/example.com/config?projectIdOrName=$VERCEL_PROJECT_ID"
   ```

   Vercel's documentation does not say if a token for one project may ask the second question. If it is
   refused (403), make a token for the whole team ("All Projects") instead.
4. `VERCEL_TEAM_ID` (team Settings, General, `team_…`) is needed only for a token with the scope "Full
   Account". Avoid that one: it opens everything you have at Vercel.
5. Check that `NEXT_PUBLIC_SITE_URL` in Vercel and `WEB_URL` here are the website's own address, and that
   every other domain in the project's Settings, Domains **redirects** to it. A domain that does not is
   treated as someone's own, so it shows shared chats and nothing else.
6. Restart the API. In Settings, connect a subdomain of a domain that you own **outside** the one of the
   website, because its own subdomains are refused. Add the DNS record, wait for "Working", share a chat
   and open the link in a private window. On your domain, `/api/v1/health` and `/app` must not open.

**Limits.** The Hobby plan allows 50 domains in one project, including the website's own, and is not for
commercial use. `MAX_OWN_DOMAINS` (40) stops before that, for all people together, and the API log then says
"no place for another domain". On the Pro plan you can raise it. Vercel's limits for requests are far away: 100
changes and 500 looks at DNS settings a minute.

**In your Vercel account.** A domain that is removed here is taken off the project. It may still be listed under
Domains of your team, which does no harm. The API does not delete it there, because it could be one of
yours.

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
