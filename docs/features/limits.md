# Limits

| What | Limit | Setting |
|---|---|---|
| File size | 10 MB | `MAX_FILE_MB` |
| Pages in a file | 700 | `MAX_PAGES`, and `NEXT_PUBLIC_MAX_PAGES` for the website's texts |
| Scanned pages read in a file | The first 200. Each is a request to the AI | in `app/ingestion/worker.py` |
| Rows of a table | 50,000 (300,000 filled cells) for totals, the first 5,000 for search, 200 columns, 50 sheets | in `app/ingestion/tables.py` |
| Pictures taken out of a file | 30, at most 1600 pixels wide or high | in `app/ingestion/figures.py` |
| Files per person | 20 | `MAX_FILES` |
| Projects per person | 50 | in `app/api/projects.py` |
| Questions per person | 20 a minute, 200 a day | `CHAT_PER_MINUTE`, `DAILY_REQUEST_LIMIT` |
| AI tokens per person | 300,000 a day | `DAILY_TOKEN_LIMIT` |
| Downloads of all data | 3 a minute and one at a time for each person, 5 at a time together. At most 3 to 17 minutes, by size | in `app/api/account_export.py` |
| Making or updating shared links | 20 a minute for each person | in `app/api/shares.py` |
| Opening shared chats | 60 a minute for each address | in `app/api/shares.py` |
| Own domains | One for each person. For all together 25 through Custom Domain API and 200 through Caddy | in `app/domains/service.py`, `MAX_OWN_DOMAINS`, `MAX_CADDY_DOMAINS` |
| Connecting a domain | 10 an hour for each person, 12 checks a minute | in `app/api/own_domain.py` |
| Logo and preview picture | 2 MB and 16 million pixels, 20 changes a minute | in `app/domains/pictures.py` |
| Connected apps and keys | 30 apps, 10 keys. The other limits are in [MCP server](mcp.md#limits) | in `app/mcp_server/` |
| Sign-in attempts | 20 a minute for each address and each account | `AUTH_PER_MINUTE` |
| Emails to verify an address | One a minute, five an hour for each account and each visitor, 20 an hour to one address | in `app/api/email_check.py` |
| Password reset emails | Five an hour for each account | in `app/api/auth.py` |
| Second step | 5 tries for one sign-in, 20 wrong app codes a day for each account | in `app/two_step/service.py` |
| Security settings | 30 new methods or sets of codes an hour for each account, 10 wrong passwords an hour in one session | in `app/two_step/service.py` and `app/api/security.py` |

"Each address" is the visitor's, as Vercel passes it on. Someone who calls the API directly can invent
it, so those limits also count what Cloudflare saw (`CF-Connecting-IP`), with ten times as much room.

People see what they have used in Settings, and under the question box from 75% of the daily questions on.

The website checks the size before uploading (`frontend/lib/files.ts`) and mentions the limits in its
text (`frontend/messages/`). Change those too if you change a file limit. The pages are easier: to go from 700
to 200, set `MAX_PAGES` in Render and `NEXT_PUBLIC_MAX_PAGES` in Vercel to `200`, and deploy both again. Files
that are there already stay.

**Room in the database:** a book of 592 pages took about 5 MB, so 500 MB hold roughly 80 to 100. There is no limit of
pages for each person. [Alerts in Discord](../guide/discord-alerts.md) tell you when 80% are used.
