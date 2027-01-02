# Map of the backend

Python 3.13, uv, FastAPI, SQLAlchemy async, Pydantic AI. Paths start at `backend/`.

## Shape of the system

```
browser ── Next.js :3000 ── rewrite /api/v1/* ── FastAPI :8000 ── Postgres + pgvector :5433
                                                    │  └─ worker (same process) reads new files
                                                    ├─ file storage: local disk or Supabase
                                                    └─ AI: Gemini or DeepSeek, then Groq, or the offline model
```

- The browser only talks to the website's address, so the session cookie is first-party.
- The API is one process on purpose. The worker, the rate limits and the wake-up signal are in memory.
- With no `GEMINI_API_KEY`, `app/agent/offline.py` and a local embedder replace the AI. The rest of the
  path is the same. All tests run this way.

## Where to look

| Question | File |
|---|---|
| Why did it cite, or refuse? | `app/agent/grounding.py`, `app/agent/agent.py` (RULES) |
| Why was a sum refused? | `app/agent/calculator.py` |
| Why is this line marked, or none? | `best_quote` in `app/rag/text.py` |
| Why is this source called weak? | `matches_loosely` in `app/rag/text.py` |
| Why did search return this? | `app/rag/search.py` |
| Why is the offline answer odd? | `app/agent/offline.py` |
| Why is this drawing a figure, or not? | `app/ingestion/pdf_figures.py` |
| Why is this total so? | `app/rag/table_math.py`, `app/agent/table_tool.py` |
| Why did a file fail? | `app/ingestion/worker.py`, `app/ingestion/parse.py` |
| Which files may a chat see? | `chat_scope` in `app/api/threads.py` |
| Who is signed in? | `get_current` in `app/api/deps.py` |
| Who must verify an email? | `app/api/email_check.py` |
| Who must do a second step? | `first_step_done` in `app/api/auth.py` |
| May this app read over MCP? | `open_access` in `app/mcp_server/connections.py` |
| Every setting | `app/core/config.py` |
| Every table | `app/db/models.py` |

## Files

| File | Does |
|---|---|
| `app/main.py` | Builds the app, adds the routers under `/api/v1`, starts and stops the worker |
| `app/storage.py` | `save`, `load`, `delete` for file bytes: Supabase if its keys are set, else disk |
| `app/seed.py` | Makes the demo account |
| `app/alerts.py` | Messages to Discord. Listens to the log: whatever is logged with an exception can become one |
| `app/core/config.py` | All settings, read from `.env`. `get_settings()` is cached |
| `app/core/errors.py` | `AppError(status, code, message)`. Users see the message, or its translation, which is found by the code |
| `app/core/logging.py` | JSON logs, request ids, `event(...)` |
| `app/core/mail.py` | The words of each email, and sending over SMTP in three lines. `False` if the server failed, `MailBusy` if a code never got its turn |
| `app/core/mail_layout.py` | How emails look: `compose` and the parts `say`, `note`, `code`, `button` |
| `app/core/mail_assets/` | The HTML layout, and `make_images.py`, which draws the pictures into `frontend/public/email/` |
| `app/core/ratelimit.py` | `check_rate(key, limit, seconds)` and `forget(key)`, in memory. For a limit per visitor use `limit_visitor` in `app/api/deps.py` |
| `app/core/security.py` | Password hashes, random tokens |
| `app/db/models.py` | Every table |
| `app/db/session.py` | Engine, `SessionLocal`, `get_db` |
| `app/api/deps.py` | `Db`, `CurrentUser`, the session cookie and the Origin check. `SignedIn` also lets in an account that waits for its email check |
| `app/api/auth.py` | Sign-up, sign-in, sign-out, reset, account |
| `app/api/email_check.py` | The rules for verifying an email: codes, limits, replacing an unproven account |
| `app/api/verify_email.py` | Its endpoints |
| `app/api/account_export.py` | Everything of one account as a ZIP that is streamed while it is made |
| `app/api/google.py` | Google sign-in (code flow with state and PKCE) and `/auth/options` |
| `app/api/two_step.py` | The second step, signing in with a passkey, the new password after a backup code, "This wasn't me" |
| `app/api/security.py` | Security settings. `ProvenUser` is a signed-in user who proved it in the last ten minutes, `ReachableUser` also has a checked address |
| `app/two_step/codes.py` | App codes (TOTP), backup codes, and the encryption with `SECRET_KEY` |
| `app/two_step/passkeys.py` | What a browser is asked for, and the check of its answer |
| `app/two_step/service.py` | Methods, codes and begun steps in the database. `save` ends every change with a notice, `take_back` undoes it |
| `app/two_step/notices.py` | The emails about changes: `write` in the same transaction, `send_forever` with retries |
| `app/api/documents.py` | Upload in three steps, list, rename, move, delete, retry, one passage |
| `app/api/file_parts.py` | A picture from a file, and the cited rows of a table |
| `app/api/projects.py` | Projects, `own_project` |
| `app/api/threads.py` | Chats, `own_thread`, `own_document_ids`, `chat_scope` |
| `app/api/chat_export.py` | A chat as Markdown with footnotes |
| `app/api/made_files.py` | Downloading a file the AI made |
| `app/api/shares.py` | A chat shared by link: the copy, the owner's switch, and the one public read |
| `app/api/own_domain.py` | "Your own domain" in Settings: connect, check, remove, and the look of shared chats there |
| `app/domains/names.py` | Which domains and which short names are allowed |
| `app/domains/hosted.py` | The requests to Custom Domain API. `ProviderDown`: nothing is known. `ProviderRefused`: a clear no |
| `app/domains/try_hosted.py` | Tries the real Custom Domain API once, by hand, before the feature is turned on |
| `app/domains/caddy.py` | The other way, a server of ours: which DNS records lead to it. Its files are in `deploy/caddy/` |
| `app/domains/service.py` | `connect`, `check`, `disconnect`, and `tend_forever`, which looks again and cleans up |
| `app/domains/pictures.py` | Draws the logo and the preview picture again, small and clean |
| `app/api/chat.py` | One chat turn: limits, history, streaming, saving, follow-up work |
| `app/api/memories.py` | Memory, what an answer did to it, undo, and answer ratings |
| `app/api/usage.py` | What is used today, and the ratings for the owner |
| `app/api/mcp_auth.py` | OAuth for apps: discovery, registering, tokens, and what the page `/connect` asks |
| `app/api/connections.py` | Connected apps and keys in Settings |
| `app/mcp_server/endpoint.py` | The address `/mcp`: who may come in |
| `app/mcp_server/server.py` | The MCP server: every tool, resource and prompt |
| `app/mcp_server/ask.py` | The tool `ask`: the agent without the tools that change something |
| `app/mcp_server/connections.py` | Codes, tokens and keys in the database |
| `app/mcp_server/clients.py` | Which app is asking, and where it may be sent back to |
| `app/agent/agent.py` | The agent: RULES and tools. `_run` adds the cache, call limit, timeout and trace |
| `app/agent/memory_tools.py` | The four memory tools, and what the instructions say about the person. A file cannot write to memory |
| `app/agent/table_tool.py` | The work of `calculate_table`: finds sheet and column, and the rows to cite |
| `app/agent/deps.py` | `ChatDeps`: everything one turn may touch, and the passages it found |
| `app/agent/grounding.py` | `REFUSAL`, `OFF_TOPIC`, `check_citations`, `saved_citations`, `is_ungrounded`, and `settle`, which every answer goes through |
| `app/agent/model_order.py` | Which AI answers first and which one next, in the chat and for connected apps |
| `app/agent/models.py` | Builds that order, with tries and waits, `ask_utility` for small jobs, error texts |
| `app/agent/queue.py` | The queue for MegaSeek: 10 requests in a minute, 3 at once, for all users together |
| `app/agent/offline.py` | The rule-based stand-in for an AI |
| `app/rag/embed.py` | Vectors: Gemini or local word hashing, both 768 long |
| `app/rag/search.py` | `hybrid_search`: vectors and full text, merged by rank |
| `app/rag/summary.py` | File summaries |
| `app/rag/follow_ups.py` | Questions to ask next, from the sections of the cited files |
| `app/rag/numbers.py` | Numbers in one spelling, also written out or with "million" and "lakh", and which ones a source lacks |
| `app/rag/table_math.py` | Reads numbers in every spelling, and exact sums over rows |
| `app/rag/text.py` | Words, sentences, `best_quote`: the line that proves a claim, or none, and `matches_loosely`: is a source weak |
| `app/ingestion/parse.py` | File bytes to blocks with page and heading level |
| `app/ingestion/tables.py` | Excel and CSV: rows, the header, passages of rows |
| `app/ingestion/cell_format.py` | A number or date the way the sheet shows it |
| `app/ingestion/slides.py` | PowerPoint: one page for each slide |
| `app/ingestion/images.py` | Pictures made small, upright and without metadata |
| `app/ingestion/figures.py`, `pdf_figures.py` | Takes the pictures out of a file, with their captions |
| `app/ingestion/figure_jobs.py` | Saves, describes and indexes them after the text is ready. Reads photos |
| `app/ingestion/web.py` | Fetches a public web page safely and turns it into Markdown |
| `app/ingestion/chunk.py` | Blocks to passages, and the outline |
| `app/ingestion/worker.py` | The job queue in Postgres: parse, embed, save |
| `app/core/heavy.py` | One piece of heavy work at a time, because of the 512 MB: reading files, photos, PDFs |
| `app/agent/settle.py` | The last check of every answer, in the chat and over MCP |
| `app/making/` | Files and diagrams the AI makes: `tree.py` reads Markdown, `template.typ` and `office.py` write files, `diagrams.py` checks Mermaid, `service.py` puts it together, `store.py` keeps it |
| `app/memory/service.py` | Every line goes in through `prepare` (refuses secrets) and `write` (limits, near-duplicates). `relevant` picks those for a prompt |
| `app/memory/notes.py` | The note after an answer, the list of changes in a message, undo, and `take_back` before an answer is replaced |
| `evals/` | Sample files, questions and `run.py`, which scores answers. `claims.py` scores the marked lines and the label for a weak source |
| `migrations/versions/` | `0001` everything, `0002` projects, `0003` Google sign-in, `0004` pinned chats, `0005` email verification, `0006` two-step login, `0007` shared links, `0008` "This wasn't me", `0009` own domains, `0010` made files, `0011` kinds of memory, `0012` rows of tables and figures, `0013` MCP, `0014` the id at Custom Domain API, `0015` the way of a domain |

## Tables

`users` own one `workspaces` row, which owns `projects`, `documents` and `threads`.

| Table | Notes |
|---|---|
| `users` | `password_hash` is null for Google users. `google_id` is unique. `email_check_due` is true while the account waits, `email_verified_at` is set once the address is proven |
| `email_checks` | The one code and link that are valid now, as hashes. One row for each account that waits |
| `auth_sessions`, `password_resets` | Hold only hashes of tokens. `proved_at`: last sign-in or confirmation. `signs_in`: a reset after password and backup code |
| `authenticator_apps`, `passkeys` | The methods of two-step login. A row in either turns it on |
| `backup_codes` | Hashes. Using one deletes it |
| `security_notices` | One email about a change: the hash behind its button, when the change was, and `sent_at`, `tries`, `next_try_at` for sending it |
| `auth_challenges` | Second steps and passkey requests that were begun, for ten minutes |
| `projects` | Deleting one deletes its threads and sets `documents.project_id` to null |
| `documents` | `status`: uploaded, parsing, indexing, ready, failed. `sha256` stays null until the bytes arrive |
| `chunks` | One passage: text, section, pages, vector, `embed_model`, and a generated `tsv`. `figure` is set when it is about a picture. For a sheet, the pages are its row numbers |
| `doc_trees` | The outline as JSON |
| `table_parts` | The rows of a spreadsheet, 500 in each, for totals |
| `figures` | A picture in a file: caption, description, size, where it is stored. Or the text of a Mermaid diagram |
| `jobs` | Queue for the worker. `type`: ingest, figures, describe |
| `threads` | `project_id`, `scope_document_ids` (the user's pick), rolling `summary` |
| `messages`, `tool_calls` | Messages in AI SDK format, with checked `citations` |
| `shares` | One link for a chat: its token, and the copy made when it was shared. Goes with the chat |
| `own_domains` | One domain of a person at Custom Domain API, its state and DNS records. **Outlives its owner**: without `user_id` it only waits to be taken off there |
| `share_names` | The short name of a shared chat on that domain. Goes with the share and with the domain |
| `share_looks` | Name, logo, preview picture and highlighter colour for shared chats on the own domain |
| `made_files` | The text and the sources of files the AI made. Goes with the chat |
| `memories` | `kind`: about or work. `by_ai` turns false once the person edits it. `thread_id` is set for a note of the AI about a chat, and goes with that chat |
| `usage_daily`, `feedback` | Daily counters, ratings |
| `mcp_connections`, `mcp_tokens` | Apps and keys that may read over MCP, and the tokens of the apps. Hashes only |
| `mcp_clients`, `mcp_codes` | Apps that registered themselves, and codes that wait for two minutes to be exchanged |

Row level security is on for every table with no policies. The API connects as the owner, so this only
shuts out other ways in, such as Supabase's public API.

## API

All under `/api/v1`. Errors look like `{"error": {"code", "message", "values"}}`. `values` is only there when the message has some, such as a limit.

| Method and path | Does |
|---|---|
| `GET /health` | Status and AI mode |
| `POST /auth/sign-up`, `/auth/sign-in`, `/auth/sign-out` | Sessions |
| `POST /auth/forgot-password`, `/auth/reset-password` | Reset |
| `GET`, `POST /auth/verify-email` | Is a check due, and enter the code |
| `POST /auth/verify-email/link`, `/resend`, `/address` | The button in the email (only for the account that is signed in), a new email, another address |
| `GET /auth/options`, `/auth/google`, `/auth/google/callback` | Google sign-in |
| `GET`, `POST /auth/second-step`, `POST /auth/second-step/passkey-options` | The second step |
| `POST /auth/passkey-options`, `/auth/passkey` | Sign in with a passkey |
| `GET`, `POST /auth/new-password` | A new password after a backup code |
| `POST /auth/verify-email/start` | A code for an open account whose address was never checked |
| `POST /auth/not-me` | "This wasn't me" in an email about a change |
| `GET /security`, `POST /security/proof`, `/security/proof/passkey-options` | What is set up, and proving who is there |
| `POST`, `DELETE /security/app`, `POST /security/app/confirm` | Authenticator app |
| `POST /security/passkeys/options`, `/security/passkeys`, `PATCH`, `DELETE /security/passkeys/{id}` | Passkeys |
| `POST /security/backup-codes`, `DELETE /security/two-step` | New codes, turn everything off |
| `GET`, `PATCH`, `DELETE /account` | The signed-in user |
| `GET /account/export` | A ZIP with all files, chats and data of the signed-in user |
| `POST /documents/upload-url` | Step 1: name, size, optional `project_id` |
| `PUT /documents/{id}/content` | Step 2: the bytes |
| `POST /documents/{id}/complete` | Step 3: queue it |
| `GET /documents`, `GET`, `PATCH`, `DELETE /documents/{id}` | `PATCH` takes `name` and `project_id` (null takes it out) |
| `POST /documents/{id}/retry` | Process again |
| `GET /documents/{id}/passages/{chunk_id}` | A passage with the text around it |
| `GET /documents/{id}/figures/{figure_id}` | A picture from the file |
| `GET`, `POST /projects`, `PATCH`, `DELETE /projects/{id}` | Projects |
| `GET`, `POST /threads`, `GET`, `DELETE /threads/{id}` | Chats. `POST` takes `project_id` |
| `GET`, `PUT`, `DELETE /threads/{id}/share` | The link of a chat: see it, make or update it, turn it off |
| `GET`, `DELETE /shares` | All links that are on, and turning all of them off |
| `GET /documents/{id}/links` | How many shared copies quote a file |
| `PUT /threads/{id}/share/name` | A short name on the own domain, or none |
| `GET /shares/{token}` | The copy, for everyone with the link. This and the next two are the only data without a session |
| `GET /shares/at/{host}/{address}` | The same on the owner's domain, by token or short name, with the look |
| `GET /shares/pictures/{file}` | A logo or preview picture, by its random name |
| `GET`, `POST`, `DELETE /own-domain`, `POST /own-domain/check` | The own domain. `providers` are the ways that are on, with their places. `offered` is false without one |
| `GET /own-domain/allowed?domain=` | Caddy asks if it may get a certificate. No session |
| `PUT /own-domain/look`, `PUT`, `DELETE /own-domain/pictures/{kind}` | How shared chats look there. `kind`: `logo`, `preview` |
| `POST /chat` | One question. Streams the AI SDK UI message protocol |
| `GET /chat/{thread_id}/stream`, `POST /chat/{thread_id}/stop` | Reconnect to an active answer or stop it |
| `GET`, `POST`, `DELETE /memories`, `PATCH`, `DELETE /memories/{id}` | Memory |
| `GET /messages/{id}/memory` | What an answer did to memory. Waits up to 20 seconds for the note after the answer |
| `POST /messages/{id}/memory/{index}/undo` | Takes one change back, once |
| `POST /feedback` | Rate an answer |
| `GET`, `DELETE /connections`, `DELETE /connections/{id}` | Connected apps and keys: list, end all, end one |
| `POST /connections/keys` | A new key. The only answer with the key in it |
| `GET`, `POST /connect/request` | What an app asks for, and the person's yes or no |
| `POST /connect/register`, `/connect/token`, `/connect/revoke` | For apps, without a session |

Outside `/api/v1`: `/mcp`, and `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server` and
`/.well-known/openid-configuration`, each also with `/mcp` at the end.

## Tests

| File | Covers |
|---|---|
| `test_api.py` | Accounts, files, chat, memory, limits |
| `test_memory.py` | Notes of the AI, limits, undo, what a file cannot do, memory off |
| `test_email_check.py` | Verifying an email, and what an account may do until then |
| `test_notices.py` | Notices and reset links arrive whatever the mail server does, and a full line opens no account |
| `test_mail.py` | The emails, and a mail server that fails or hangs |
| `test_visitor_limits.py` | Limits per visitor with invented addresses, and reset emails per account |
| `test_account_export.py` | The ZIP with everything: contents, names, missing files, one at a time |
| `test_shares.py` | Sharing: who may, what the copy leaves out, updates, off means off |
| `test_own_domain.py` | Own domains: every state, theft, lies about the host, names, pictures, cleaning up. `fake_hosted.py` plays Custom Domain API, DNS and the domains |
| `test_mcp_auth.py` | Connecting an app, keys, and every attack on both |
| `test_mcp_tools.py` | Each MCP tool with the official client, limits, permissions, other users |
| `test_migrations.py` | A migration waits only a moment for a slow query, tries again, and gives up cleanly |
| `test_isolation.py` | One user can never reach another's data |
| `test_account_recovery.py` | "This wasn't me", a checked address first, the last backup code, links that work once |
| `test_two_step.py` | Second step, passkeys, backup codes, proof. `passkey_device.py` plays the device |
| `test_projects.py` | Project scope, moving, deleting |
| `test_production.py` | Google sign-in and Supabase Storage against fakes, hosted settings |
| `test_models_and_offline.py` | Model choice, fallback, offline answers |
| `test_text_units.py` | Parsing, chunking, quotes, citations |
| `test_tables.py` | Excel and CSV, numbers in every spelling, totals |
| `test_file_types.py` | Slides, photos, web pages, pictures in files. `office.py` makes the files |
| `test_quotes.py` | Which line proves a claim, in several languages, when none does, and when a source is weak |

`conftest.py` gives a signed-in `client` and `make_client` with helpers: `upload`, `upload_sample`,
`thread`, `ask`. Tests use the database `askmystuff_test` and empty it. Never point them at another.
