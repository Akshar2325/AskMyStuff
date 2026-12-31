# Deploy the API

The API goes to Render, and the database and files to Supabase. Both have a free plan. The website
comes after this: [Deploy the website](../../../frontend/docs/guide/deploy.md).

Nobody has done these steps with this project yet, so follow the checks.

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
   - the others if you have them. Leave the rest empty.
4. Check: `https://<your-api>.onrender.com/api/v1/health` says `"status":"ok"`. Tables are created
   when the API starts.

Run **one** copy of the API. The worker that reads files and the rate limits live inside it.

## 3. Keep it awake

Free databases pause when nobody uses them. `.github/workflows/keep-alive.yml` calls the API once a day,
from the `main` branch, at https://askmystuff-api.aksharbhesaniya.com. For another address, add a
repository **secret** `API_URL` under Settings, Secrets and variables, Actions. The free Render plan still
sleeps between visits, so the first request after a pause takes about a minute.

## 4. Check the real thing

After the website is online too:

- Sign up, upload a PDF, wait for "Ready", ask about it and open a citation.
- Ask something the file does not say. It should refuse.
- Make a project and check that its chat does not see files outside it.
- Share a chat, open the link in a private window, turn the link off and load the page again. It is gone.
- Download your data in Settings and open the ZIP.
- Delete the test account.

## Your own server instead

`docker compose up --build -d` runs everything on one machine, the website included. Then:

- Put a proxy with HTTPS (Caddy or nginx) in front of port 3000.
- Set `WEB_URL` in `.env` to your https address.
- In `docker-compose.yml`, change the database password, and give `web` a build argument
  `NEXT_PUBLIC_SITE_URL` with the same address.
- Back up the `db-data` and `file-data` volumes.
