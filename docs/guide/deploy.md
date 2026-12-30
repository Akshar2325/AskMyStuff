# Deploy

The website goes to Vercel, the API to Render, and the database and files to Supabase. All three have
a free plan. Vercel's free plan does not allow commercial use.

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
   - the others if you have them. Leave the rest empty.
4. Check: `https://<your-api>.onrender.com/api/v1/health` says `"status":"ok"`. Tables are created
   when the API starts.

Run **one** copy of the API. The worker that reads files and the rate limits live inside it.

## 3. Website on Vercel

1. Import the repository and set the root directory to `frontend`.
2. Add two environment variables before the first build, because they are read during the build:
   - `API_URL`: `https://<your-api>.onrender.com`
   - `NEXT_PUBLIC_SITE_URL`: the website's own address
3. Deploy. If the address is not what you put in `WEB_URL`, change it in Render.
4. For Google sign-in, add `https://<your-site>/api/v1/auth/google/callback` in Google's console.

## 4. Keep it awake

Free databases pause when nobody uses them. In GitHub, add a repository **variable** `API_URL` with the
API's address. `.github/workflows/keep-alive.yml` then calls it once a day. The free Render plan still
sleeps between visits, so the first request after a pause takes about a minute.

## 5. Check the real thing

- Sign up, upload a PDF, wait for "Ready", ask about it and open a citation.
- Ask something the file does not say. It should refuse.
- Make a project and check that its chat does not see files outside it.
- Install the site on a phone.
- Open `/robots.txt`, `/sitemap.xml` and `/llms.txt`, and check they show your domain.
- Submit the sitemap in Google Search Console and Bing Webmaster Tools.
- Delete the test account.

## Your own server instead

`docker compose up --build -d` runs everything on one machine. Then:

- Put a proxy with HTTPS (Caddy or nginx) in front of port 3000.
- Set `WEB_URL` in `.env` to your https address.
- In `docker-compose.yml`, change the database password, and give `web` a build argument
  `NEXT_PUBLIC_SITE_URL` with the same address.
- Back up the `db-data` and `file-data` volumes.
