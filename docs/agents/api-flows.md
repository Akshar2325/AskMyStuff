# Flows in the backend

What the browser does before and after: [website flows](website-flows.md).

## Upload

1. The website checks type and size (`useUpload` in `frontend/lib/queries.ts`), then makes three
   requests: `upload-url`, `content`, `complete`.
2. `api/documents.py` stores a `documents` row, then the bytes with `storage.save`. `complete` checks the
   real type and adds a `jobs` row, then calls `worker.wake()`.
3. `worker.ingest`: `storage.load` → `parse` → `make_chunks` → `_save_passages`, which
   embeds and saves `chunks` in batches and keeps those that are there → `doc_trees` → status `ready`. It can
   run twice safely. Three failed tries without getting further mark the file `failed`.
   A spreadsheet gives rows instead of blocks: `make_table_chunks`, and `table_parts` for totals. A photo is
   read by the AI and becomes its own only figure.
4. For a kind in `WITH_FIGURES`, `ingest` leaves a job of type `figures`: `figure_jobs.take_out` saves the
   pictures. With an AI it leaves a job of type `describe`, which does four and leaves the next one. Jobs of type
   `ingest` always go first, and these two never change the status of a file.
5. The site polls the file list while any file is not settled.

## A question

1. A new chat starts with `POST /threads`.
2. `POST /chat` with `thread_id`, `text` and `document_ids`. In `api/chat.py`:
   - rate limit and daily limit
   - `own_thread`, then `own_document_ids` drops ids that are not the user's or not in the project
   - `chat_scope` decides the files: the user's pick, else all files of the project, else `None`
   - the question is saved. With memory on, the account and fitting lines are loaded. The agent runs
3. Tools in `agent/agent.py` read `ctx.deps.scope`. Each passage they return gets an id like `S1` in
   `ChatDeps.sources`.
4. A server-owned task produces the answer and buffers its stream while it runs. The browser can
   disconnect without stopping it. Returning to an unfinished chat reconnects through
   `GET /chat/{thread_id}/stream` and replays the active answer from the beginning.
   Nothing here waits for long: a model that is silent for 30 seconds is swapped for the next one, and
   a question's vector gets one try of 8 seconds. Without a vector, search uses words only.
5. `_Turn.save` runs `check_citations`: unknown ids are removed, and each real one gets the sentence that
   supports it, or no quote if none does by its words. The only passage of an answer also gets `weak` if it
   hardly matches. Read saved citations through `saved_citations`. An answer with code, or over 600
   characters, without one real source becomes the refusal (`is_ungrounded`). Lines that only repeat the
   account or memory do not count for the length. The checked text goes out as
   the `data-answer` part and replaces the streamed text.
6. `_Turn.follow_up` runs after the reply: write a title, update the rolling summary. Next to it,
   `notes.write` may add a note to memory. It stores the change in the answer as a `data-memory` part,
   and the website asks for it with `GET /messages/{id}/memory`. Both may fail without the user noticing.
7. "Answer again" deletes the last answer. `notes.take_back` first removes what that answer added to
   memory. Whatever else replaces an answer must call it too.

An answer that fails or is stopped before its first word is saved too, with a `data-failed` part that
says why.

Pressing Stop calls `POST /chat/{thread_id}/stop`. The server cancels the task and saves a checked
partial answer if there is text. Both endpoints check ownership of the chat. In-flight generation
depends on the running API process.

## Which files a chat may use

| Chat | User picked files | `scope` |
|---|---|---|
| Outside a project | no | `None`: every file of the workspace |
| Outside a project | yes | those files |
| In a project | no | all files of the project now, maybe `[]` |
| In a project | yes | those files, only if they are in the project |

`[]` finds nothing, and `_why_empty` explains it. The three tools that take a file id go through
`_document`, which refuses a file outside the scope.

## A shared chat

1. "Share" above a chat calls `PUT /threads/{id}/share`. It locks the chat, refuses one that is being
   answered, and stores a copy in `shares`: title, questions, finished answers, and what each source
   shows. The same call later puts a new copy behind the same link.
2. A visitor opens `/share/<token>` on the website. Its server asks `GET /shares/{token}` and passes the
   visitor's address along in `X-Forwarded-For`, because visits are limited per address.
3. Turning the link off deletes the row, and so does deleting the chat, its project or the account. The
   next visit gets the 404 of a link that never was. Nothing on the way may keep a copy: `no-store`.

The token is stored as it is, unlike the others, because its owner has to see the link again. It is left
out of the log.

## An app over MCP

1. `POST /mcp` arrives at `Endpoint` in `app/mcp_server/endpoint.py`, before the MCP library. It checks the
   Origin, looks the token up with `open_access`, applies the limits and puts who is asking into the context
   variable `access`. Without a token the answer is 401 with `WWW-Authenticate`. A browser goes to `/docs/mcp`.
2. The library (`mcp`, stateless) reads the message and calls a function in `app/mcp_server/server.py`. `tool`
   around each of them checks the permission and the limits, and turns errors into words for the model.
3. The functions use `hybrid_search`, `passages_query` and the `own_*` helpers with `me.current`.

Connecting: `/connect` on the website calls `GET` and `POST /connect/request` with what the app put into the
address. The answer is where to send the browser. The app then calls `POST /connect/token`, and only that makes
the row in `mcp_connections`. [Features](../features/mcp.md) has the rules.

## Sign-in

- Password: `sign_in` checks the hash and calls `first_step_done`.
- Google: `/auth/google` sets a short cookie with state, PKCE verifier and the page to return to, and
  sends the browser to Google. `/auth/google/callback` checks the state, swaps the code for a profile,
  finds or makes the user, and calls `first_step_done`. Any failure goes to `/sign-in?error=google`.
- `first_step_done` calls `start_session`, which stores the hash of a random token and sets the
  `ams_session` cookie. With two-step login on, it stores an `auth_challenges` row instead, sets the
  `ams_second_step` cookie and answers `{"second_step": {"passkey", "app"}}`. **Never call `start_session`
  right after a password or Google.**
- Second step: `POST /auth/second-step` takes an app code or a backup code. It counts the try before it
  checks. `POST /auth/passkey` takes a passkey, with or without a password before it.
- Backup code: at the second step or in the password field. Both add a `password_resets` row, set the
  `ams_new_password` cookie and answer `{"new_password": true}`. `POST /auth/new-password` saves the
  password, and signs in only if `signs_in` is set, which takes a password or Google before the code.
- Passkeys: every challenge is a row in `auth_challenges` with a purpose. The answer names its challenge,
  and `finish` deletes the row, so it works once and for that purpose only.
- Sign-up, if there is a mail server: the account is made with `email_check_due`. After the session is
  saved, `start_check` looks at the limits, and `send_check` stores hashes of a code and a link token and
  sends the email. If the mail server does not take it, the flag is cleared again. `verify_code` or
  `verify_link` ends the wait through `confirm_address`. Each change locks the user's row first.
- Security settings: `ProvenUser` answers 403 `proof_needed` when `proved_at` of the session is older than
  ten minutes. `POST /security/proof` renews it. `ReachableUser` answers 403 `verify_first` for a new method
  while `email_verified_at` is empty and the server can send email. `POST /auth/verify-email/start` and the
  usual `POST /auth/verify-email` change that. The account stays open meanwhile.
- A change ends in `service.save`: it writes a `security_notices` row in the same transaction, so its
  `changed_at` equals the `created_at` of a new method, then commits and wakes the loop that sends it.
  Every change first locks the user and looks its session up again. `POST /auth/not-me`
  calls `take_back` and then sets the `ams_new_password` cookie.
- Every flow locks the row in `users` first, then takes its token out with `DELETE ... RETURNING`.
- Each request: `get_signed_in` finds the session, and `get_current` refuses an account that waits with
  403 `verify_email`. A request that changes something must come from an
  address in `Settings.origins`.
