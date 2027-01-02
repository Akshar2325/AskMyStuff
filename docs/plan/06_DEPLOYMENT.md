# Deployment (free)

**Frontend:** Vercel. **API + worker:** Render free web service. **Database, auth, files:** Supabase.

> Commercial use: Vercel Hobby does not allow it. Use a paid Vercel plan or deploy Next.js to Cloudflare Workers, and check the terms of every other service.

## 1. Supabase
1. Create a project in a region near your users.
2. Enable the `vector` extension.
3. Create a private storage bucket `documents`.
4. Turn on Google login. Add custom SMTP for email login, since the built-in sender is very limited.
5. Use the **session pooler** connection string (the direct one is IPv6 only by default).
6. Run `alembic upgrade head`.

## 2. Keys
Create a Gemini key in AI Studio and a Groq key. Store them only in host environment settings.

## 3. API on Render
- New Web Service from GitHub, root `apps/api`, same region as the database
- Build: `pip install -r requirements.txt`
- Start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- Health check: `/api/v1/health`
- Add the env variables. Run one process; the worker starts with the app.
- Watch memory: the limit is 512 MB, so parse one file at a time and load no local ML models.

## 4. Web on Vercel
- Import the repo, root `apps/web`
- Set the `NEXT_PUBLIC_*` variables
- Add the Vercel URL to API `CORS_ORIGINS` and to Supabase redirect URLs

## 5. Keep-alive
A daily GitHub Actions cron calls `/api/v1/health`, which queries the database so Supabase doesn't pause. The API still sleeps between visits; show a "waking up" state in the UI.

## 6. Check after deploy
Sign up, upload, wait for ready, ask, open a citation, ask something not in the file, delete the file, check logs for errors.

## Alternatives
| Option | Note |
|---|---|
| Google Cloud Run | Generous free allowance, needs a billing account. Background work stalls with request-based billing, so trigger jobs by request (e.g. Cloud Tasks) |
| Koyeb | New accounts face card requirements and plan limits |
| Hugging Face Spaces | Docker Spaces now need a paid plan |

## When you outgrow free
First move the API to an always-on paid instance, then upgrade the database, then add Redis and a separate worker.
