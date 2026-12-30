# Features

| Feature | In short |
|---|---|
| [Files](files.md) | Upload PDF, DOCX, TXT and MD, at any time |
| [Chat and sources](chat.md) | Answers from your files, each claim linked to its sentence |
| [Projects](projects.md) | Folders whose chats see only their own files |
| [Memory](memory.md) | Remembers how you like answers |
| [Accounts](accounts.md) | Sign up, sign in, reset, delete |
| [Website](website.md) | Themes, landing page, installing, search engines and AI agents |

## Limits

| What | Limit | Setting |
|---|---|---|
| File size | 10 MB | `MAX_FILE_MB` |
| Pages in a file | 200 | `MAX_PAGES` |
| Files per person | 20 | `MAX_FILES` |
| Projects per person | 50 | in `backend/app/api/projects.py` |
| Questions per person | 20 a minute, 200 a day | `CHAT_PER_MINUTE`, `DAILY_REQUEST_LIMIT` |
| AI tokens per person | 300,000 a day | `DAILY_TOKEN_LIMIT` |
| Sign-in attempts | 20 a minute for each address and each account | `AUTH_PER_MINUTE` |

The website checks size before uploading (`frontend/lib/files.ts`) and mentions the limits in its text
(`frontend/lib/content.ts`). Change those too if you change a file limit.
