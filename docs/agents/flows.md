# Flows

## Upload

1. `useUpload` in `lib/queries.ts` checks type and size, then `uploadFile` in `lib/api.ts` makes three
   requests: `upload-url`, `content`, `complete`.
2. `api/documents.py` stores a `documents` row, then the bytes with `storage.save`. `complete` checks the
   real type and adds a `jobs` row, then calls `worker.wake()`.
3. `worker.ingest`: `storage.load` → `parse` → `make_chunks` → `embed_documents` → save `chunks` and
   `doc_trees` → status `ready`. It can run twice safely. Three failed tries mark the file `failed`.
4. The site polls the file list while any file is not settled.

## A question

1. `start-chat.tsx` creates a thread, keeps the question with `holdFirstQuestion` and opens the chat.
   `chat.tsx` sends it. In an existing chat, `chat.tsx` sends directly.
2. `POST /chat` with `thread_id`, `text` and `document_ids`. In `api/chat.py`:
   - rate limit and daily limit
   - `own_thread`, then `own_document_ids` drops ids that are not the user's or not in the project
   - `chat_scope` decides the files: the user's pick, else all files of the project, else `None`
   - the question is saved, fitting memories are loaded, and the agent runs
3. Tools in `agent/agent.py` read `ctx.deps.scope`. Each passage they return gets an id like `S1` in
   `ChatDeps.sources`.
4. Text streams to the browser as it is written.
5. `_Turn.save` runs `check_citations`: unknown ids are removed, and each real one gets its best matching
   sentence. The checked text goes out as the `data-answer` part and replaces the streamed text.
6. `_Turn.follow_up` runs after the reply: save memories, write a title, update the rolling summary.
   It may fail without the user noticing.

Pressing stop ends the stream. `_Turn.watch` saves what was written so far.

## Which files a chat may use

| Chat | User picked files | `scope` |
|---|---|---|
| Outside a project | no | `None`: every file of the workspace |
| Outside a project | yes | those files |
| In a project | no | all files of the project now, maybe `[]` |
| In a project | yes | those files, only if they are in the project |

`[]` finds nothing, and `_why_empty` explains it. The three tools that take a file id go through
`_document`, which refuses a file outside the scope.

## Sign-in

- Password: `sign_in` checks the hash, `start_session` stores the hash of a random token and sets the
  `ams_session` cookie.
- Google: `/auth/google` sets a short cookie with state and PKCE verifier and sends the browser to
  Google. `/auth/google/callback` checks the state, swaps the code for a profile, finds or makes the
  user, and calls `start_session`. Any failure goes to `/sign-in?error=google`.
- Each request: `get_current` finds the session. A request that changes something must come from an
  address in `Settings.origins`.

## Paper on the landing page

`story.tsx` measures the chapters on scroll and writes a number like 1.5 into a ref. On each frame
`paper-stage.ts` asks `blendAt` which two shapes each sheet is between, blends their pose and bend, and
adds the turning and lifting of the active page. React state changes only when the chapter or the
active page changes.
