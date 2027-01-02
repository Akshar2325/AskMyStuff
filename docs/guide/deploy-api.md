# Deploy the API

The API goes to Render, and the database and files to Supabase. Both have a free plan. The website
comes after this: [Deploy the website](deploy-website.md).

Follow the checks: each shows that the part before it works.

## 1. Supabase

Do both Supabase parts of [Connect your keys](connect-keys.md). Keep the session pooler address, the
project URL and the secret key at hand.

## 2. API on Render

1. Push this repository to GitHub.
2. In Render choose New, then Blueprint, and pick the repository. `render.yaml` sets it up.
3. Fill in the values it asks for:
   - `DATABASE_URL`: the session pooler address
   - `WEB_URL`: the address the website will have, like `https://askmystuff.vercel.app`
   - `SUPABASE_URL` and `SUPABASE_SECRET_KEY`: needed, because Render wipes its disk on every restart
   - `SECRET_KEY` is made for you. Copy it somewhere safe: authenticator apps stop working without it.
   - the others if you have them. Leave the rest empty. [Every setting](settings.md) explains each.
   - Leave `CUSTOM_DOMAIN_API_KEY` and `CADDY_HOST` empty until their [guide](../own-domains/README.md) says so.
4. Check: `https://<your-api>.onrender.com/api/v1/health` says `"status":"ok"`. Tables are created
   when the API starts.

Run **one** copy of the API. The worker that reads files and the rate limits live inside it.

## 3. Keep it awake

Free databases pause when nobody uses them. `.github/workflows/keep-alive.yml` calls the API once a day,
from the `main` branch. For your own copy, add a repository **secret** `API_URL` with the address of your API under
Settings, Secrets and variables, Actions. The free Render plan still
sleeps between visits, so the first request after a pause takes about a minute.

## 4. Check the real thing

After the website is online too:

- Sign up, upload a PDF, wait for "Ready", ask about it and open a citation.
- Ask something the file does not say. It should refuse.
- Make a project and check that its chat does not see files outside it.
- Share a chat, open the link in a private window, turn the link off and load the page again. It is gone.
- Download your data in Settings and open the ZIP.
- Add `https://<website>/mcp` to Claude or another app, allow it, ask it about a file, then disconnect it in
  Settings.
- Delete the test account.

## Deploy a new version

A merge to `main` starts Vercel and Render at the same moment, and either can be first. Usually that does
not matter, and you can leave everything on: for a few minutes one side may be older than the other. To be sure when
a version changes both sides, deploy **the website first, then the API**:

1. In Render, open the service, then Settings, and turn Auto-Deploy off.
2. Fill in new settings in Render before the new version runs. [Every setting](settings.md) explains each.
3. Merge to `main` and wait until Vercel says "Ready".
4. In Render choose Manual Deploy, then "Deploy latest commit". Watch the log.
5. Do the checks above, and turn Auto-Deploy on again.

The release with email verification, two-step login, shared links, the download of all data and ten
languages needs this order. `SECRET_KEY` must be there before step 4. The blueprint makes it when it
syncs. For a service without the blueprint, make one with `openssl rand -base64 32`.

### While only one side is new

| Running | What people notice |
|---|---|
| New website, old API | Asking, uploading and signing in work. The new parts say that something is missing: sharing, shared links, the download and "Security" in Settings. Nobody is asked to verify an email |
| Old website, new API | People with an account notice nothing. When `SMTP_HOST` is set, **new accounts are stuck**: every request is refused until the email is verified, and the old website has no page for that, so the link in the email leads to "Page 404". As soon as the new website is there, the same accounts can go on |

### While the API changes the tables

The new version changes the tables when it starts, and the old one goes on answering until the new one is
healthy. The changes only add tables and columns with a default, so the old version keeps working with
them. "A table is in use, trying again" in the log is fine. If it gives up after five times, nothing was
changed and the old version stays: deploy again. An answer that is being written when the old version
stops is saved as far as it got.

### Going back

Repairing the new version and deploying again is nearly always better. The old API does not start on a
database that is newer than itself ("Can't locate revision identified by"), so going back takes two steps,
and the first one deletes data:

1. With the code of the **new** version and `DATABASE_URL` set to the real database, run
   `uv run alembic downgrade <number>` with the last number the old version has in `migrations/versions/`.
   For the release above that is `0004`. It deletes every shared link and everyone's two-step login.
2. Roll back the API in Render at once, then the website in Vercel. The old website cannot sign in people
   who use two-step login, so never roll back only the website.

## Your own server instead

`docker compose up --build -d` runs everything on one machine, the website included. Then:

- Put a proxy with HTTPS (Caddy or nginx) in front of port 3000.
- Set `WEB_URL` in `.env` to your https address.
- In `docker-compose.yml`, change the database password, and give `web` a build argument
  `NEXT_PUBLIC_SITE_URL` with the same address. At any other domain the site shows shared chats only.
- Back up the `db-data` and `file-data` volumes.
- Do not let a cache in front of it keep pages: one address has ten languages.
