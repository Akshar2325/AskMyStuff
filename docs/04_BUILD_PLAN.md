# Build plan

Finish and verify each phase before the next.

| Phase | Work | Done when |
|---|---|---|
| 0 Spikes | Gemini chat + embedding call; PageIndex check (TRD §4); stream one tool call to `useChat` | All three run locally, findings written down |
| 1 Base | Monorepo, Docker Postgres, migrations, auth, CI | Login works; API rejects bad tokens |
| 2 Ingestion | Upload, worker, parsing, chunking, embedding, status | A PDF reaches ready; restart mid-job recovers |
| 3 RAG chat | Hybrid search, agent, streaming, citations, refusal | Cited answers; unanswerable question is refused |
| 4 Tools and trees | Tool activity UI, outline and page tools, PageIndex | Long-document question shows the tool steps |
| 5 Memory | Summaries, user memory, management screen | Preference persists in a new thread; delete works |
| 6 Frontend polish | Landing page, onboarding, empty/error states | Lighthouse and accessibility targets met |
| 7 Hardening | Rate limits, RLS tests, fallback, evals | PRD §9 targets met |
| 8 Deploy | See deployment doc | Full journey works on the live URL |

## Tests
- Unit: chunking, rank fusion, citation check, model fallback
- Integration: ingestion and chat with a fake model (CI uses no quota)
- Isolation: user A cannot read user B's files, chunks, threads or memory
- E2E (Playwright): sign up → upload → ask → open citation → delete
- Injection: a file containing "ignore your instructions" changes nothing
- Evals: at least 30 questions over 3 sample documents, including 8 that have no answer. Measure correctness, citation accuracy, refusal. Run manually to save quota.
