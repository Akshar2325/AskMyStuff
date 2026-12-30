# Documentation

| Folder | For | What it holds |
|---|---|---|
| [guide/](guide/) | People | Setting up, connecting keys, deploying, and [each feature](guide/features/README.md) |
| [agents/](agents/README.md) | AI coding agents | A map of every file, how requests flow, rules, and recipes for changes |
| `01_PRD.md` to `06_DEPLOYMENT.md` | Background | The original specification, written before the code |

When the specification and the code disagree, the code and the guide are right. The differences:

- Sign-in, sessions and passwords are our own code. The specification planned Supabase Auth.
- The section outline is our own code and lives in Postgres. The PageIndex library is not used.
- The folders are `backend/` and `frontend/`, not `apps/api` and `apps/web`.
- Projects, Google sign-in without Supabase, dark theme and the installable app were added later.
