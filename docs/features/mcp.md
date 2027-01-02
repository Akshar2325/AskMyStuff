# MCP server: files in other AI apps

People add `https://<website>/mcp` to Claude, ChatGPT, Cursor, VS Code or any other app that speaks MCP.
The app can then search and read their files and chats. It can only read. What people see about it is on
the page `/docs/mcp` of the website.

## What an app can do

| Permission | Tools |
|---|---|
| `files:read`, always on | `list_files`, `list_projects`, `search_files`, `get_outline`, `read_pages`, `summarize_file`, `compare_files`, `search`, `fetch` |
| `chats:read` | `list_chats`, `search_chats`, `read_chat` |
| `ask` | `ask` |

`search` and `fetch` have the names and shapes that ChatGPT asks for. Files are also resources
(`askmystuff://files/<id>`), and there are two prompts. An app sees only the tools it may use. There is no
tool for memory or account data, and none that writes.

`ask` runs the agent of the chat and checks the answer with the same function, `settle` in
`app/agent/grounding.py`. It counts as a question of the day. Nothing is saved in the person's chats, and the
agent keeps only the tools that read. A new tool of the agent has to be put into `READS` or `CHANGES` in
`app/mcp_server/ask.py`, and a test fails until someone has decided that.

The models are asked in the order of `MCP` in `app/agent/model_order.py`: Gemini, then DeepSeek, then Groq. When
one of them is busy or silent and nobody answers, `ask` starts the answer again, up to four times and after 2, 5,
10 and 20 seconds, all within 100 seconds (`PAUSES` and `TIMEOUT`). DeepSeek gets one request in each try. A Gemini
model that was silent is passed over, but never all of them (`next_try` in `app/agent/models.py`). When only quotas
are used up, `ask` does not try again. If the AI stays busy, the app gets an error and the question does not count.
Each try is in the log as `mcp ask again`.

## Two ways in

**Signing in (OAuth 2.1).** The app asks `/mcp`, gets 401 with the place to look, and finds everything else
by itself:

1. `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server` say where to sign in.
2. The app says who it is: with the address of a document about itself, which the API fetches with the same
   checks as a web page a person adds, or by registering. The first is what the MCP specification wants since
   2026-07-28, and older apps do the second.
3. It opens `/connect` on the website. The person signs in there if needed, sees the name of the app, where
   it goes back to and what it may read, and presses "Allow" or "Cancel".
4. The app exchanges a code for an access token (1 hour) and a refresh token (60 days from its last use).

**A key**, made in Settings, for apps that cannot sign in and for scripts. It is shown once. Making one asks
for the same proof as a change to two-step login.

## What keeps it safe

- **Tokens and keys open `/mcp` and nothing else.** A session of the website does not open `/mcp`.
- **Only hashes are stored.** Every request looks its connection up, so "Disconnect" works at once.
- **The app goes back only where it registered**, letter by letter. On this computer the port may differ.
  An address that does not fit is shown as an error, and nobody is sent there. That is also true for other
  mistakes of an app: the person decides if they go back.
- **PKCE with S256 is required**, and a code works once for two minutes. If it comes a second time, what the
  first one got ends too.
- **Refresh tokens change with each use.** An old one that comes back after two minutes means that someone
  copied it, and the connection ends. Within two minutes it is taken for an answer that got lost while the
  server was waking up.
- **The name of an app is only what it says about itself.** The page says so, and says which site it is from
  if that is known.
- **No other site can show or press the page**: it cannot be framed, and the API checks the Origin.
- **An email tells about each new app and key**, with "This wasn't me", which ends all of them. A new password
  does too: whoever knew the old one may have connected something.
- **An account that waits for its email check gets nothing.**

Connecting an app does not ask for the password again if someone is signed in. The email is there for that.

## Limits

| What | Limit |
|---|---|
| Tools | 60 a minute for each person, among them 30 searches, 10 summaries and 5 questions |
| Requests | 120 a minute for each app or key, 240 for each person |
| Wrong tokens | 120 a minute for each address |
| Connections | 30 apps and 10 keys for each person, 20 new ones of each an hour |
| Registering apps | 20 a minute for each address, 1,000 an hour together. An app that nobody allowed is forgotten after a day |
| A request | 256 KB. One answer has about 20,000 characters of a file, then says where to go on |

They are in `app/mcp_server/` and `app/api/mcp_auth.py`. The guide on the website names some of them, and
`frontend/tests/mcp-docs.test.ts` compares.

## Trying it

No setting is needed: every address comes from `WEB_URL`. With both servers running, make a key in Settings
and run

```bash
npx @modelcontextprotocol/inspector --cli http://localhost:3000/mcp --transport http \
  --header "Authorization: Bearer YOUR_KEY" --method tools/list
```
