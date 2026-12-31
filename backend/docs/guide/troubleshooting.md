# Troubleshooting the API

| You see | Do this |
|---|---|
| `port is already allocated` or `address already in use` | Another copy is running on port 5433 or 8000. Stop it, or run `docker compose down`. |
| `docker-credential-desktop: executable file not found` | Docker's settings mention Docker Desktop, which is not installed. Remove the `credsStore` line from `~/.docker/config.json`. |
| `relation "projects" does not exist` | Run `uv run alembic upgrade head`. |
| "This request came from an unknown site" | Open the site at the address in `WEB_URL`. `127.0.0.1` and `localhost` count as different. |
| Answers are only quoted sentences | Offline mode. Set `GEMINI_API_KEY` in `.env` and restart the API. |
| Poor answers after adding a Gemini key | Choose "Process again" on the older files. |
| "The free AI quota is used up for now" | Wait a minute, or add `GROQ_API_KEY`. |
| A file says "Failed" | Open the file to read why. Scanned PDFs need a Gemini key. |
| No password reset email | Without SMTP settings, the link is printed in the API log. |
| "email not sent" in the API log | The mail server refused the email or did not answer. The line names the kind of error. Render's free plan blocks the ports 25, 465 and 587: use another port your mail provider offers, or a paid plan. |
| Nobody is asked to verify their email | Without SMTP settings, or when an email cannot be sent, new accounts work right away. |
| "Google sign-in did not finish" | The redirect address in Google's console must match exactly. See [Connect your keys](connect-keys.md#google-sign-in). |
| Settings shows no "Authenticator app" | Set `SECRET_KEY`. See [Connect your keys](connect-keys.md#secret-key). |
| "This server can no longer check codes from your app" | `SECRET_KEY` is not the one the app was set up with. Put the old one back, or remove the app in Settings and set it up again. |
| Correct app codes are refused | The clock of the phone or of the server is more than 30 seconds off. |
| "Passkeys don’t work at this address" | Open the site at the address in `WEB_URL`, with https or on localhost. |

The API log is one JSON object per line. All lines of one request share a request id. Problems with the
website itself: [frontend troubleshooting](../../../frontend/docs/guide/troubleshooting.md).
