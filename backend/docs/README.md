# API documentation

The API reads uploaded files, finds the passages that answer a question, and checks every citation.
The website has its own documentation in [frontend/docs](../../frontend/docs/README.md).

## For people

| Page | Read it to |
|---|---|
| [Work on the code](guide/develop.md) | Run, test and change the API |
| [Connect your keys](guide/connect-keys.md) | Add Gemini, Groq, Supabase, Google sign-in, people's own domains or email |
| [Deploy](guide/deploy.md) | Put the database, the files and the API online |
| [Troubleshooting](guide/troubleshooting.md) | Fix a problem |

## Features, and how each one works

| Feature | In short |
|---|---|
| [Files](features/files.md) | PDF, Word, Excel, CSV, PowerPoint, text, web pages and photos become passages that can be searched, and the pictures in them come along |
| [Chat and sources](features/chat.md) | Answers from the files, each claim linked to its sentence |
| [Sharing](features/sharing.md) | A copy of a chat for everyone with its link, until it is turned off, also on a domain of one's own |
| [MCP server](features/mcp.md) | Claude, ChatGPT, Cursor and other apps read someone's files, if they allow it |
| [Projects](features/projects.md) | Folders whose chats see only their own files |
| [Memory](features/memory.md) | Remembers how someone likes answers and what they worked on |
| [Accounts](features/accounts.md) | Sign up, sign in, reset, delete |
| [Limits](features/limits.md) | Sizes, counts and daily limits, and where to change them |

## For AI coding agents

Start with [AGENTS.md](../AGENTS.md), then read only what you need.

| Page | Read it when |
|---|---|
| [Map](agents/map.md) | You look for a file, a table or an endpoint |
| [Flows](agents/flows.md) | You need to know what calls what |
| [Recipes](agents/recipes.md) | You add an endpoint, tool, table, setting or file type |

## The original plan

[plan/](plan/) holds the specification for the whole project, written before the code. Where it differs
from the code, the code is right:

- Sign-in, sessions and passwords are our own code. The plan was Supabase Auth.
- The section outline is our own code and lives in Postgres. The PageIndex library is not used.
- The folders are `backend/` and `frontend/`, not `apps/api` and `apps/web`.
- Projects, Google sign-in without Supabase, dark theme and the installable app were added later.
- [07_TELEGRAM_BOT.md](plan/07_TELEGRAM_BOT.md) is newer: the plan for a feature that is not built yet.
