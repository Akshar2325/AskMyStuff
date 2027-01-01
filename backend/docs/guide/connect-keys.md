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
| Custom Domain API or Caddy | Shared chats open at the website's address only | People can connect a domain of their own for them |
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

## Custom Domain API, for people's own domains

With this, Settings offers "Your own domain": people show their shared chats at a subdomain of theirs
([what they see](../features/sharing.md#on-a-domain-of-ones-own)). [Custom Domain API](https://customdomainapi.com)
stands in front of the website for these domains: it has their certificates and passes each visit on. No domain of a
user is added to Vercel.

> **Not tried with a real account yet.** The code follows its [reference](https://customdomainapi.com/docs/api/).
> Steps 5 and 6 show if it works. Leave the key out of the API until then, and nobody sees the feature.

1. Make an account at https://app.customdomainapi.com and open **Free**. It has 25 domains and needs no card. "Edges"
   are for the paid plans. Use the account for this website only, because every domain in it counts.
2. **The address for the service.** In Vercel, open the project of the website, then Settings, Domains, and add one name
   of yours, such as `shares-origin.example.com`, without a redirect. Add its DNS record as Vercel shows it. In
   Settings, Environment Variables, set `NEXT_PUBLIC_SHARE_ORIGIN_HOST` to the same name.
3. **The origin.** In Custom Domain API, open Origin and add that name. Turn on **"behind a CDN or proxy"**, because
   Vercel does not know people's domains and would refuse them. The page shows a token. Put it into
   `CUSTOM_DOMAIN_ORIGIN_TOKEN` in Vercel and deploy again. It is no secret: the website shows it at
   `https://shares-origin.example.com/.well-known/custom-domain-origin-verification`. When it is there, press
   "Verify and use". `/app` at that address must be "not found".
4. **The assertion key.** On the same page, press "Get your assertion key", so that each visit says which domain it is
   for. Nothing of it goes into this project: the website only reads the name of the domain, and the API decides whose
   it is ([why that is enough](../features/sharing.md#on-a-domain-of-ones-own)).
5. **The API key.** Make one under API keys. Try it on your computer first, as `CUSTOM_DOMAIN_API_KEY` in `.env`, with a
   name that you own and that leads nowhere:

   ```bash
   uv run python -m app.domains.try_hosted chat.example.org
   ```

   It adds the name, reads it, looks for it in the list and removes it again, and prints every answer.
6. Put the key into the settings of the API, never of the website, and restart it. In Settings, connect a subdomain of a
   domain that you own **outside** the one of the website, because its own subdomains are refused. Add both records and
   wait for "Working". That is only said after the API opened the domain itself, over https, and our page there knew its
   name. Then share a chat and open the link in a private window. On your domain, `/app`, `/sign-in`,
   `/api/v1/health` and `/mcp` must be "not found". Turn the link off, and remove the domain in Settings: both end at once.

**It stays at "Setting up HTTPS".** Look at the domain in the dashboard: it has four checks, and says what is wrong
with each. "origin" failing means step 2, 3 or 4. The log of the API has the line "the website does not get the name of
the domain" when the page opens without the header of step 4.

**Limits.** `MAX_OWN_DOMAINS` (25) is for all people together. When it is full, the log says "no place for another
domain". Raise it only together with the plan. 100 GB a month are included; above that it gets slower and costs nothing.
All visitors of these domains arrive from the addresses of the service, so each domain has a limit of its own, 240
visits a minute.

**When an answer gets lost.** A domain that was made although no answer came keeps a row without an owner. It serves
nothing, and the API removes it at the service by itself. The log says "custom domain api did not answer" or "custom
domain api said no".

**Turning it off.** Without `CUSTOM_DOMAIN_API_KEY` the domains stop at once and the normal links go on. First let people
remove their domains, or remove them in the dashboard, because the API no longer does it then.

## Caddy, as the other way for people's own domains

A small server of your own can do the same as Custom Domain API, for more domains and without another company. When both are
on, people choose in Settings and see how many places each way has left. A full one cannot be chosen.

| Setting | |
|---|---|
| `CADDY_HOST` | The name of the server, such as `domains.example.com`. It turns this way on |
| `MAX_CADDY_DOMAINS` | How many domains it may have, 200 if you leave it out. `0` offers it to nobody, for a trial |

How to set up the server, step by step: [deploy/caddy](../../../deploy/caddy/README.md). Either way works without the other.

The places that are taken are counted in the database (`own_domains`), so a restart of Render or Vercel changes nothing.
Only the limits are settings.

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
