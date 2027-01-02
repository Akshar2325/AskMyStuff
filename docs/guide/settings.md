# Every setting

Nothing here is needed on your own computer. Online, the **needed** ones are marked. How to get a key:
[Connect your keys](connect-keys.md). Never put a secret into the code or into the settings of the website.

| Where it runs | Put the settings in | Example file |
|---|---|---|
| The API on your computer | `.env` in the main folder | [`.env.example`](../../.env.example) |
| The API online | Render: the service, then Environment | The same |
| The website on your computer | `frontend/.env.local` | [`frontend/.env.example`](../../frontend/.env.example) |
| The website online | Vercel: the project, then Settings, Environment Variables | The same |
| Your own Caddy server | `deploy/caddy/.env` on that server | [`deploy/caddy/.env.example`](../../deploy/caddy/.env.example) |

Restart the API after a change. Deploy the website again after a change.

## The API

| Name | What it does | Without it |
|---|---|---|
| `DATABASE_URL` | **Needed online.** Address of Postgres. At Supabase, the session pooler | The database of Docker Compose |
| `WEB_URL` | **Needed online.** Exact address of the website, without `/` at the end. Sign-in, emails, passkeys and MCP use it | `http://localhost:3000` |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | **Needed on Render**, which wipes its disk. Keep files in Supabase Storage. Secret | Files on the disk, in `STORAGE_DIR` |
| `SUPABASE_BUCKET` | Name of the private bucket | `documents` |
| `STORAGE_DIR` | Folder for files when Supabase is not set | `backend/data/files` |
| `GEMINI_API_KEY` | Written answers, search by meaning, scans and photos. Secret | Answers are quoted sentences |
| `GROQ_API_KEY` | Second AI when Gemini is busy. Secret | Nothing to fall back on |
| `MEGASEEK_API_KEY` | Offers DeepSeek in the chat, and as a backup for connected apps. Needs Gemini too. Secret | Only Gemini |
| `UTILITY_MODEL`, `EMBED_MODEL` | Names of the models for small tasks and for search. Who writes the answers, and who comes next, is in `backend/app/agent/model_order.py` | The ones in `.env.example` |
| `SECRET_KEY` | Encrypts the keys of authenticator apps. Keep it: with another one their codes stop working. Secret | Two-step login with passkeys only |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | "Continue with Google". The second is secret | No such button |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Emails: codes, reset links, notices. The password is secret | Nobody has to verify an email. Reset links are in the log |
| `CUSTOM_DOMAIN_API_KEY` | Own domains through [Custom Domain API](../own-domains/custom-domain-api.md). Secret | This way is hidden |
| `MAX_OWN_DOMAINS` | How many domains that way may have, for all people together | 25 |
| `CADDY_HOST` | Own domains through [your Caddy server](../own-domains/caddy.md). Its name | This way is hidden |
| `MAX_CADDY_DOMAINS` | How many domains that way may have. 0 offers it to nobody | 200 |
| `ADMIN_EMAILS` | Who may open the Feedback page, with commas between. Make the account first | Nobody |
| `DAILY_REQUEST_LIMIT`, `DAILY_TOKEN_LIMIT` | Questions and AI tokens for each person in a day | 200 and 300,000 |
| `CHAT_PER_MINUTE`, `AUTH_PER_MINUTE` | Questions and sign-in attempts in a minute | 20 and 20 |
| `MAX_PAGES` | Pages in a file. Set `NEXT_PUBLIC_MAX_PAGES` of the website to the same | 700 |
| `MAX_FILE_MB`, `MAX_FILES` | Size of a file, and files for each person. Change the texts of the website too | 10 and 20 |
| `DISCORD_ERRORS_WEBHOOK`, `DISCORD_WARNINGS_WEBHOOK` | [Alerts in Discord](discord-alerts.md) when something breaks. Without the second, the first gets everything. Secret | No alerts |
| `DATABASE_LIMIT_MB` | What the plan of the database allows. Discord hears about it at 80% | 500 |
| `SESSION_DAYS` | How long a sign-in lasts | 30 |
| `CORS_ORIGINS` | Other websites that may use the API, with commas between | Only `WEB_URL` |
| `OFFLINE_WORD_DELAY` | Seconds between two words in offline mode | 0.012 |

All limits: [Limits](../features/limits.md).

## The website

None of these is secret. Everyone can read what starts with `NEXT_PUBLIC_`.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:1ece0e3e11d24a4f0ceeb86881866b181a5f479431ab24bc6c9c6631d45f31b6 -->

| Name | What it does | Without it |
|---|---|---|
| `API_URL` | **Needed online.** Where the API is, without a path. Read while building | `http://localhost:8000` |
| `NEXT_PUBLIC_SITE_URL` | **Needed online.** Public address of the website. Every other domain shows shared chats only. Read while building | `http://localhost:3000` |
| `NEXT_PUBLIC_SHARE_ORIGIN_HOST` | The extra address for [people's own domains](../own-domains/README.md), without `https://`. Read while building | Own domains do not open |
| `NEXT_PUBLIC_MAX_PAGES` | Pages in a file, as the texts of the website say it. The API checks it with `MAX_PAGES`. Read while building. Docker Compose uses `MAX_PAGES` from the root `.env` by default | 700 |
| `CUSTOM_DOMAIN_ORIGIN_TOKEN` | Shows Custom Domain API that this address is ours | "Verify and use" fails there |

<!-- /coderabbit-ai-generated:v1 -->

## Your own Caddy server

Only if you [run one](../own-domains/caddy.md).

| Name | What it does |
|---|---|
| `API_URL` | Where the API is. The same as in Vercel |
| `SHARE_ORIGIN` | The same name as `NEXT_PUBLIC_SHARE_ORIGIN_HOST` |
| `ACME_EMAIL` | Let's Encrypt writes here when a certificate has a problem |

## GitHub Actions

| Name | What it does |
|---|---|
| `API_URL`, a repository secret | The address that `keep-alive.yml` calls once a day |
