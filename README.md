# DocChat (working name): project documents

A multi-user chatbot that answers questions **only from the files a user uploads**, with visible tool calls, citations and memory.

| File | Purpose |
|---|---|
| `AGENT_PROMPT.md` | Paste this into your coding agent |
| `docs/01_PRD.md` | What to build and why |
| `docs/02_TRD.md` | Stack, architecture, RAG, agent, memory, security |
| `docs/03_DATA_AND_API.md` | Database schema, endpoints, stream events |
| `docs/04_BUILD_PLAN.md` | Phases, acceptance criteria, tests |
| `docs/05_RESOURCES.md` | Free APIs, services, libraries, links |
| `docs/06_DEPLOYMENT.md` | Free deployment, step by step |

## Added beyond the raw idea
Login and data isolation, citations, "not found in your files" refusal, processing status, delete/re-upload, scanned PDF handling, free-tier rate limit handling, memory controls, prompt-injection defence, privacy notice, evaluation tests, logging.

## Defaults chosen for you (change before building if wrong)
1. Files: PDF, DOCX, TXT, MD. Max 10 MB and 200 pages per file, 20 files per user.
2. English first. No billing in v1.
3. Agent framework: Pydantic AI (not LangChain).
4. Personal / non-commercial launch. If you will charge money or use it for a business, see the hosting note in `06_DEPLOYMENT.md`.

## Two limits of "free" to know first
- Gemini free tier content is used to improve Google's products. Do not upload private or client documents on it.
- Free hosting sleeps after idle time, so the first request can be slow.
