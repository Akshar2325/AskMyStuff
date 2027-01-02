# Documentation

AskMyStuff answers questions only from the files someone uploads, and shows the sentence behind each claim.
The API is in `backend/`, the website in `frontend/`. To start both on your computer, see the
[main README](../README.md).

## Set it up and run it

| Page | Read it to |
|---|---|
| [Connect your keys](guide/connect-keys.md) | Add Gemini, Groq, DeepSeek, Supabase, Google sign-in, two-step login or email |
| [Every setting](guide/settings.md) | See all environment variables: what each does, where it goes and what happens without it |
| [Alerts in Discord](guide/discord-alerts.md) | Hear about it when something breaks: channels, webhooks and a test |
| [Deploy the API](guide/deploy-api.md), then [the website](guide/deploy-website.md) | Put everything online, and later a new version |
| [People's own domains](own-domains/README.md) | Choose between [Custom Domain API](own-domains/custom-domain-api.md) and a [server of your own with Caddy](own-domains/caddy.md) |
| Troubleshooting: [the API](guide/troubleshooting-api.md), [the website](guide/troubleshooting-website.md) | Fix a problem |

## Change the code

| Page | Read it to |
|---|---|
| [Work on the API](guide/develop-api.md) | Run, test and change the API |
| [Work on the website](guide/develop-website.md) | Run, test and change the website |
| [DESIGN.md](../frontend/DESIGN.md) | Follow the colors, type and motion |
| [Translations](../frontend/messages/README.md) | Change words, or add a language |

## Features, and how each one works

| Feature | In short |
|---|---|
| [Accounts and sign-in](features/accounts.md) | Sign up, verify an email, sign in with a password, Google or a passkey, two-step login, reset, delete |
| [Files](features/files.md) | PDF, Word, Excel, CSV, PowerPoint, text, web pages and photos become passages that can be searched |
| [Chat and sources](features/chat.md) | Answers from the files, each claim linked to its sentence |
| [Sharing](features/sharing.md) | A copy of a chat for everyone with its link, until it is turned off, also on a domain of one's own |
| [MCP server](features/mcp.md) | Claude, ChatGPT, Cursor and other apps read someone's files, if they allow it |
| [Projects](features/projects.md) | Folders whose chats see only their own files |
| [Memory](features/memory.md) | Remembers how someone likes answers and what they worked on |
| [Limits](features/limits.md) | Sizes, counts and daily limits, and where to change them |
| [The app](features/app.md) | Chat, files, projects, memory and accounts, as people see them |
| [Landing page and website](features/website.md) | Intro, paper story, themes, loading bar, footer, installing, search engines and AI agents |
| [Languages](features/languages.md) | Ten languages: how one is chosen, what is translated and what is not |
| [404 page and its game](features/not-found.md) | What an unknown address shows, and how the game works |

People who use the website have guides of their own there: `/docs`, `/docs/mcp` and `/docs/own-domain`.

## For AI coding agents

Start with the `AGENTS.md` of the folder you change: [backend](../backend/AGENTS.md) or
[frontend](../frontend/AGENTS.md). Then read only what you need.

| | API | Website |
|---|---|---|
| **Map**: where a file, table, endpoint, page or component is | [map](agents/api-map.md) | [map](agents/website-map.md) |
| **Flows**: what calls what | [flows](agents/api-flows.md) | [flows](agents/website-flows.md) |
| **Recipes**: how to add something | [recipes](agents/api-recipes.md) | [recipes](agents/website-recipes.md) |

## The original plan

[plan/](plan/) holds the specification for the whole project, written before the code. Where it differs
from the code, the code is right:

- Sign-in, sessions and passwords are our own code. The plan was Supabase Auth.
- The section outline is our own code and lives in Postgres. The PageIndex library is not used.
- The folders are `backend/` and `frontend/`, not `apps/api` and `apps/web`.
- Projects, Google sign-in without Supabase, dark theme and the installable app were added later.
- [07_TELEGRAM_BOT.md](plan/07_TELEGRAM_BOT.md) is newer: the plan for a feature that is not built yet.
