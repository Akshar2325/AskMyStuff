# Work on the website

You need Node 24, pnpm and a running API: follow [Work on the API](../../../backend/docs/guide/develop.md)
first. The browser tests also need Chrome.

## Run it with live reload

```bash
cd frontend
pnpm install
pnpm dev                             # http://localhost:3000
```

Use port 3000. The API refuses changes from any address other than the one in `WEB_URL`.

## Check your change

```bash
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test

# browser tests: with the API running, and the site from a production build on port 3000
pnpm build && pnpm start             # in one terminal
pnpm test:e2e                        # in another
```

`pnpm dev` and `pnpm build` first copy the worker and fonts of pdf.js into `public/pdfjs/`, which git ignores.
Do not call `next build` directly, or sources cannot show PDF pages.

`two-step.spec.ts` sets up an authenticator app, so start the API with a `SECRET_KEY` for it (any text). The
tests sign in often: `AUTH_PER_MINUTE=500` keeps them clear of the limit.

`pnpm format` fixes the formatting. `.github/workflows/ci.yml` runs all of this on every push to `main`
and every pull request.

## Settings

Both are read while building, not when the site starts.

| Setting                | What it is                                                  | Without it              |
| ---------------------- | ----------------------------------------------------------- | ----------------------- |
| `API_URL`              | Where the API is                                            | `http://localhost:8000` |
| `NEXT_PUBLIC_SITE_URL` | The public address, for links, the sitemap and share images | `http://localhost:3000` |
