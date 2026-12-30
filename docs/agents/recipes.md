# Recipes

## Add an endpoint

1. Write it in the fitting `backend/app/api/*.py`. A new file needs `router` and a place in `main.py`.
2. Take `current: CurrentUser` and check every id with an `own_*` helper.
3. Fail with `AppError(status, code, "What to do about it.")`.
4. Test it, and add the other-user case to `test_isolation.py` or next to the feature.
5. Add the type in `frontend/lib/types.ts` and the call in `lib/queries.ts`. Changes go through
   `useAction` with the lists to refresh.

## Add a tool for the agent

1. Add an `@agent.tool` in `agent/agent.py`. Do the work inside `_run`, which gives it the limits.
2. Respect `ctx.deps.scope` and `ctx.deps.workspace_id`. Return passages through `_show`, so they can be
   cited.
3. Mention it in RULES if the agent should know when to use it.
4. Teach `decide` in `offline.py` when to call it. Otherwise tests and offline mode never do.
5. Add its label in `frontend/lib/chat.ts`.

## Add a table or column

Follow "Change the database" in [the develop guide](../guide/develop.md). A table with user data needs a
path to `workspaces` or `users` with `ON DELETE CASCADE`, so deleting an account removes it.

## Add a setting

Add it to `Settings` in `core/config.py` with a default that works locally, to `.env.example`, to
`render.yaml` if hosting needs it, and to `docs/guide/connect-keys.md` if a person must fetch it.

## Add a file type

1. `ingestion/parse.py`: `EXTENSIONS`, `sniff_mime`, and a function that returns blocks.
2. `frontend/lib/files.ts`: the accepted types. `lib/content.ts`: the public text.
3. Add a sample and a test in `test_text_units.py`.

## Add a public page

1. Put the words in `lib/content.ts` and the page in `app/(site)/`, with `publicPage()` for its metadata.
2. Add the Markdown route, a line in `llmsTxt()`, the `sitemap.ts` entry and the path in the
   `next.config.ts` rewrite.
3. Add the path to the lists in `e2e/public.spec.ts`.

## Add a page to the app

Put it in `app/app/<name>/page.tsx`, wrap it in `Page`, link it in `sidebar.tsx`, and add it to the dark
accessibility test in `e2e/projects.spec.ts`.

## Change search or offline answers

Run both evals before and after (see the develop guide). `questions.json` was used for tuning, so only
`questions_heldout.json` tells you whether an improvement is real. Do not tune on it.
