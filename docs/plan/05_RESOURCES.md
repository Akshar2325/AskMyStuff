# Free resources (checked 30 Dec 2026)

Free limits change often. Confirm on the provider's page before relying on them.

## AI APIs
| Service | Use | Note |
|---|---|---|
| Google AI Studio: https://aistudio.google.com/apikey | Chat: `gemini-3.8-flash`, `gemini-3.5-flash-lite`. Also free: `gemini-4-hydrogen`, `gemini-helium` | Limits are per project, shown in AI Studio. Free content is used to improve Google's products |
| Gemini embeddings: https://ai.google.dev/gemini-api/docs/embeddings | `gemini-embedding-2` | 8,192 token input, 128–3072 dimensions |
| Gemini pricing: https://aistudio.google.com/docs/pricing | Check which models are free | |
| Groq: https://console.groq.com | Fallback chat | Limits have been cut recently; check your console |
| OpenRouter: https://openrouter.ai | Extra `:free` models | Optional |
| Cloudflare Workers AI: https://developers.cloudflare.com/workers-ai/ | Extra models and embeddings | 10,000 neurons/day free |

**Private/offline embeddings:** `fastembed` or `sentence-transformers` with BGE or E5 models. Free and local, but needs more RAM than a 512 MB host gives comfortably.

## Infrastructure
| Service | Free allowance | Catch |
|---|---|---|
| Supabase: https://supabase.com/pricing | 500 MB database, 1 GB files, 50k monthly users, 2 projects | Pauses after 1 week idle |
| Neon (database alternative): https://neon.com | Free Postgres with pgvector | No bundled file storage |
| Render: https://render.com/docs/free | 750 instance hours/month | Sleeps after 15 min; disk wiped; no free background worker |
| Vercel: https://vercel.com/docs/plans/hobby | Next.js hosting | Non-commercial only |
| Upstash Redis (only if you add a queue) | 256 MB, 500k commands/month | |
| Cloudflare R2 (file storage alternative) | 10 GB | |
| GitHub Actions | CI and scheduled ping | |

Database capacity: expect very roughly 40–50k chunks in 500 MB. This is an estimate; measure it.

## Libraries
**Frontend**
- shadcn/ui https://ui.shadcn.com
- Three.js https://threejs.org, React Three Fiber https://r3f.docs.pmnd.rs
- GSAP https://gsap.com (no-charge licence: https://gsap.com/community/standard-license/)
- AI SDK https://ai-sdk.dev, AI Elements (chat components), assistant-ui https://www.assistant-ui.com
- Component sources: Magic UI, Aceternity UI, React Bits (check each licence)
- Motion, Lenis, Lucide icons, TanStack Query, react-dropzone, react-markdown + rehype-sanitize, Zod

**Backend**
- FastAPI https://fastapi.tiangolo.com
- Pydantic AI https://ai.pydantic.dev (stream adapter: https://ai.pydantic.dev/ui/vercel-ai)
- google-genai https://github.com/googleapis/python-genai
- PageIndex https://github.com/VectifyAI/PageIndex
- pgvector https://github.com/pgvector/pgvector
- pypdfium2, pdfplumber, python-docx, asyncpg, Alembic, tenacity, pytest, ruff, uv

**Framework alternatives:** LangGraph (complex multi-step flows), LlamaIndex (many data connectors). Not needed for v1.
