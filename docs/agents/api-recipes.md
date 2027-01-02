# Recipes for the backend

Pages, public text and colors: [website recipes](website-recipes.md).

## Add an endpoint

1. Write it in the fitting `app/api/*.py`. A new file needs `router` and a place in `main.py`.
2. Take `current: CurrentUser` and check every id with an `own_*` helper.
3. Fail with `AppError(status, code, "What to do about it.")`.
4. Test it, and add the other-user case to `test_isolation.py` or next to the feature.
5. Add the type in `frontend/lib/types.ts` and the call in `frontend/lib/queries.ts`. Changes go through
   `useAction` with the lists to refresh.

## Add a tool for the agent

1. Add an `@agent.tool` in `app/agent/agent.py`. Do the work inside `_run`, which gives it the limits.
2. Respect `ctx.deps.scope` and `ctx.deps.workspace_id`. Return passages through `_show`, so they can be
   cited.
3. Mention it in RULES if the agent should know when to use it.
4. Teach `decide` in `offline.py` when to call it. Otherwise tests and offline mode never do.
5. Add its label in `frontend/lib/chat.ts`.
6. Put its name into `READS` or `CHANGES` in `app/mcp_server/ask.py`. Other apps get an answer only with those
   in `READS`.

## Add a tool to the MCP server

1. Add a function with `@tool(permission, title)` in `app/mcp_server/server.py`. It only reads. Check every id with
   an `own_*` helper, and return a model with a description for each field that is not obvious.
2. Add its name to `MCP_TOOLS` in `frontend/lib/docs.ts` and what it does to `docs.mcp.tools` in every language.
3. Add the case of another user to `test_nobody_reaches_the_files_or_chats_of_another`.

## Add a table or column

Follow "Change the database" in [the develop guide](../guide/develop-api.md#change-the-database). A table with user data needs a
path to `workspaces` or `users` with `ON DELETE CASCADE`, so deleting an account removes it. Add what
belongs to the person to `app/api/account_export.py` too, because the download promises everything.

## Add a setting

Add it to `Settings` in `core/config.py` with a default that works locally, to `.env.example`, to
`render.yaml` if hosting needs it, to the table in [Every setting](../guide/settings.md), and to
[Connect your keys](../guide/connect-keys.md) if a person must fetch it.

## Add a file type

1. `ingestion/parse.py`: `EXTENSIONS`, `sniff_mime`, and a function that returns blocks. Import a large library
   inside the function, because the server has 512 MB. `SHOWN` in `api/documents.py` says what opens in the browser:
   never a type that can run, such as HTML or SVG.
2. `frontend/lib/files.ts`: the accepted types, which a test compares with the API, and `kindOf`. `frontend/messages/`: the text that names them.
3. Make a small file in `tests/office.py` and test it in `test_file_types.py`.

## Change search or offline answers

Run both evals before and after (see the develop guide). `questions.json` was used for tuning, so only
`questions_heldout.json` tells you whether an improvement is real. Do not tune on it.
