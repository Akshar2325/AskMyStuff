# Troubleshooting the API

| You see | Do this |
|---|---|
| `port is already allocated` or `address already in use` | Another copy is running on port 5433 or 8000. Stop it, or run `docker compose down`. |
| `docker-credential-desktop: executable file not found` | Docker's settings mention Docker Desktop, which is not installed. Remove the `credsStore` line from `~/.docker/config.json`. |
| `relation "projects" does not exist` | Run `uv run alembic upgrade head`. |
| "This request came from an unknown site" | Open the site at the address in `WEB_URL`. `127.0.0.1` and `localhost` count as different. |
| "A table was in use each of the 5 times" when the API starts | A query held a table for too long, so the tables were not changed, and the old version keeps running. Deploy again. If it stays, look in `pg_stat_activity` for a query that does not end. |
| "Can't locate revision identified by" when the API starts | The database is newer than this version. See [Going back](deploy.md#going-back). |
| Answers are only quoted sentences | Offline mode. Set `GEMINI_API_KEY` in `.env` and restart the API. |
| Poor answers after adding a Gemini key | Choose "Process again" on the older files. |
| "The free AI quota is used up for now" | Wait a minute, or add `GROQ_API_KEY`. |
| A file says "Failed" | Open the file to read why. Scanned PDFs and photos need a Gemini key. |
| No password reset email | Without SMTP settings, the link is printed in the API log. |
| "email not sent" in the API log | The mail server refused the email or did not answer. The line names the kind of error. Render's free plan blocks the ports 25, 465 and 587: use another port your mail provider offers, or a paid plan. |
| Nobody is asked to verify their email | Without SMTP settings, or when an email cannot be sent, new accounts work right away. |
| "Google sign-in did not finish" | The redirect address in Google's console must match exactly. See [Connect your keys](connect-keys.md#google-sign-in). |
| Settings shows no "Authenticator app" | Set `SECRET_KEY`. See [Connect your keys](connect-keys.md#secret-key). |
| "This server can no longer check codes from your app" | `SECRET_KEY` is not the one the app was set up with. Put the old one back, or remove the app in Settings and set it up again. |
| Correct app codes are refused | The clock of the phone or of the server is more than 30 seconds off. |
| Settings shows no "Your own domain" | It needs `CUSTOM_DOMAIN_API_KEY` or `CADDY_HOST`. See [Connect your keys](connect-keys.md#custom-domain-api-for-peoples-own-domains). |
| "The service that connects domains is not answering" | The API log has a line "custom domain api said no" with the status. 401: the key is wrong or was revoked. `domain_limit_reached`: the account is full. 429: too many requests, wait a minute. |
| A domain stays at "Setting up HTTPS" | The API cannot open it yet. With Custom Domain API, its dashboard says which check fails. See the end of [this part](connect-keys.md#custom-domain-api-for-peoples-own-domains). |
| A domain through Caddy does not open | See the end of [deploy/caddy](../../../deploy/caddy/README.md#when-something-does-not-work). |
| An app cannot connect over MCP | `WEB_URL` must be the exact address of the website, because it is in everything that the app reads. `/.well-known/oauth-protected-resource` on the website shows it. |
| "Passkeys don’t work at this address" | Open the site at the address in `WEB_URL`, with https or on localhost. |

The API log is one JSON object per line. All lines of one request share a request id. Problems with the
website itself: [frontend troubleshooting](../../../frontend/docs/guide/troubleshooting.md).
