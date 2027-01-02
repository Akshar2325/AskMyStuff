# Map of the website

Next.js 16 (App Router), React 19, Tailwind 4, TanStack Query, AI SDK. Paths start at `frontend/`. Read
`DESIGN.md` before changing looks.

Every page is in `app/[locale]/`, once for all languages. What stands around it is `app/document.tsx`.

## Pages

| Path                                                                               | File                                                               |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `/`, `/tour`, `/privacy`, `/terms`                                                 | `(site)/`                                                          |
| `/docs/own-domain`, also as `/docs/own-domain.md`                                  | `(site)/docs/own-domain/`, `docs/own-domain.md/route.ts`           |
| `/docs`, `/docs/mcp`                                                               | `(site)/docs/`                                                     |
| `/connect`, where an app asks for access                                           | `connect/page.tsx`                                                 |
| `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`                      | `(auth)/`                                                          |
| `/verify-email`                                                                    | `(auth)/verify-email/page.tsx`                                     |
| `/not-me`, from an email about a change                                            | `(auth)/not-me/page.tsx`                                           |
| `/sign-in/two-step`                                                                | `(auth)/sign-in/two-step/page.tsx`                                 |
| `/onboarding`                                                                      | `onboarding/page.tsx`                                              |
| `/app` (new chat)                                                                  | `app/page.tsx`                                                     |
| `/app/chat/[id]`, `/app/files`, `/app/files/[id]`                                  | `app/…`                                                            |
| `/app/projects/[id]`, `/app/memory`, `/app/settings`                               | `app/…`                                                            |
| `/share/[token]` (public, not listed)                                              | `share/[token]/`                                                   |
| `/index.md`, `/tour.md`, `/privacy.md`, `/terms.md`, `/llms.txt`, `/llms-full.txt` | A folder with `route.ts` for each                                  |
| Any other address                                                                  | `app/global-not-found.tsx`                                         |
| `/robots.txt`, `/sitemap.xml`, `/manifest.webmanifest`                             | `app/robots.ts`, `app/sitemap.ts`, `manifest.webmanifest/route.ts` |

## The app: `components/app/`

| File                                               | Does                                                                                 |
| -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `gate.tsx`                                         | Shows its children only to a signed-in user                                          |
| `shell.tsx`                                        | Sidebar, phone header, and `Page` (title, intro, action)                             |
| `sidebar.tsx`                                      | Navigation, projects, chats, account menu                                            |
| `chat.tsx`                                         | One chat: `useChat`, sending, stopping, dropping files                               |
| `compare-files.tsx`                                | The window that picks two files to compare                                           |
| `voice-button.tsx`                                 | Speech to text in the question box, with `lib/voice.ts`                              |
| `usage.tsx`                                        | The bars for what is used today                                                      |
| `download-data.tsx`                                | "Your data" in Settings: saves everything as a ZIP and shows how far it is           |
| `search-chats.tsx`                                 | The search window for chats                                                          |
| `share-chat.tsx`, `shared-links.tsx`               | "Share" above a chat, and all links that are on in Settings                          |
| `share-address.tsx`                                | In that window: which of two addresses to copy, and the short name                   |
| `own-domain.tsx`, `domain-look.tsx`                | "Your own domain" in Settings: state and DNS records, and the look with its preview  |
| `connections.tsx`                                  | "Connected apps" in Settings: apps, keys, the address, making a key                  |
| `start-chat.tsx`                                   | The question box that opens a new chat, on `/app` and on a project                   |
| `made-files.tsx`                                   | Files the AI made, to download                                                       |
| `calculation.tsx`, `lib/calculation.ts`            | The table with the numbers of a sum                                                  |
| `edit-question.tsx`                                | The last question, and the box to change it                                          |
| `length-picker.tsx`                                | Short, normal or detailed answers. The choice is in `lib/answer-length.ts`           |
| `composer.tsx`                                     | The question box, file picker for the scope, attached files                          |
| `message.tsx`                                      | A question, an answer with source numbers, copy, retry, rating, "Reading your files" |
| `weak-source.tsx`                                  | The label under an answer that rests on one weak source                              |
| `memory-changes.tsx`, `memory-line.tsx`            | "Memory updated" under an answer with Undo, and the field to edit a line             |
| `tool-activity.tsx`                                | The steps above an answer                                                            |
| `passage-panel.tsx`                                | The panel of a source, with its "Page" and "Text" tabs                               |
| `sources.tsx`                                      | The list under an answer, and the box with all of them                               |
| `../ui/resizer.tsx`                                | The edge to drag, of the sidebar and of the source                                   |
| `../../lib/paper-plane.ts`                         | The plane between a number and its source                                            |
| `pdf-page.tsx`                                     | The page of a PDF with the line marked: loading, zoom, turning, problems             |
| `passage-text.tsx`                                 | The passage as text, with its sentence highlighted                                   |
| `passage-table.tsx`                                | The cited rows of a sheet as a table                                                 |
| `figures.tsx`                                      | Pictures from files: under an answer, on the page of a file, and large               |
| `mermaid-source.tsx`                               | A Mermaid diagram from a file, as its text. The one place that decides how it looks  |
| `file-icon.tsx`                                    | The icon for a kind of file                                                          |
| `uploads.tsx`, `file-list.tsx`, `file-actions.tsx` | Upload zone, file rows, file menu                                                    |
| `project-dialogs.tsx`                              | New project and rename                                                               |
| `security.tsx`                                     | Security in Settings: passkeys, app, backup codes, turning it off                    |
| `authenticator-setup.tsx`, `backup-codes.tsx`      | The QR code window, and the window with new backup codes and its printed sheet       |
| `prove-it.tsx`, `verify-first.tsx`                 | `useProof`: makes a request again after "Confirm it's you" or "Verify your email"    |

## Landing page: `components/marketing/`

| File                                                                                                        | Does                                                                                      |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `story.tsx`                                                                                                 | The five chapters. Turns scroll position into a chapter number, and holds the active page |
| `paper-scene.tsx`                                                                                           | The React Three Fiber canvas, light and camera. Loaded lazily                             |
| `paper-stage.ts`                                                                                            | The 15 sheets: materials, highlighter, turning and lifting                                |
| `paper-shapes.ts`                                                                                           | Pure math of the five shapes and the blend between them                                   |
| `paper-texture.ts`                                                                                          | Draws a page onto a texture                                                               |
| `paper-sheet.tsx`                                                                                           | Flat page for browsers without 3D                                                         |
| `pile-content.ts`                                                                                           | The five readable pages with question and answer, from `paper` in `messages/`             |
| `line-breaks.ts`                                                                                            | Where a line can end in Chinese and Japanese, for the pages and the scroll effects        |
| `scroll-effects.tsx`                                                                                        | GSAP effects, chosen in the markup with `data-fx`: title, words, count, rows, grow, fan. The gliding wheel (Lenis) |
| `intro.tsx`                                                                                                 | The intro on load. The CSS is in `globals.css`, and `lib/theme-script.ts` switches it on  |
| `scroll-line.tsx`                                                                                           | The line at the top and the tab icon that show how far down the page you are              |
| `ink-wordmark.tsx`                                                                                          | The big name at the end of the page that the cursor inks (2D canvas)                      |
| `letters.ts`                                                                                                | The letters of the name and the pen of each, for the intro and the big name               |
| `inside.tsx`, `tour.tsx`, `picture.tsx`, `questions.tsx`, `legal.tsx`, `site-header.tsx`, `site-footer.tsx` | The other sections                                                                        |

## 404 page: `components/not-found/`

| File           | Does                                                                  |
| -------------- | --------------------------------------------------------------------- |
| `run.ts`       | The rules of the game, without drawing. Tested in `tests/run.test.ts` |
| `draw.ts`      | Draws the page, the desk and the scraps                               |
| `page-run.tsx` | Keys and taps, the loop, the words and buttons                        |

## Shared

| File                                                                                       | Does                                                                                     |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `components/ui/`                                                                           | Button, dialog, field, menu, small parts. Reuse them                                     |
| `components/auth-form.tsx`, `auth-paper.tsx`, `google-sign-in.tsx`                         | Account pages                                                                            |
| `components/verify-email.tsx`, `code-input.tsx`                                            | Entering the code from the email, the page behind its button, and the six boxes          |
| `components/answer-text.tsx`                                                               | An answer as safe Markdown, for the app and for shared chats                             |
| `components/shared-page.tsx`, `lib/shared-chat.ts`                                         | The page of a shared chat, drawn on the server, and how it is loaded                     |
| `components/shown-name.tsx`                                                                | Name and logo at the top of a shared chat on its owner's domain                          |
| `lib/hosts.ts`                                                                             | Is this address the website, or a domain someone connected? For all that need to know    |
| `app/.well-known/custom-domain-*`                                                          | What Custom Domain API asks for: is this address ours, and whose page a domain shows     |
| `components/theme-toggle.tsx`, `install-button.tsx`, `service-worker.tsx`, `providers.tsx` | Theme, install, offline page, query client                                               |
| `components/page-progress.tsx`, `instrumentation-client.ts`                                | The bar at the top while a page loads, and the event that starts it                      |
| `components/passkey-sign-in.tsx`, `lib/passkeys.ts`                                        | "Use a passkey", passkeys in the email field, and errors of the browser in plain words   |
| `lib/signed-in.ts`                                                                         | Where the answer to a sign-in leads: app, second step or new password                    |
| `lib/api.ts`                                                                               | `api()`, `uploadFile()`, `downloadData()`, `ApiError`                                    |
| `lib/queries.ts`                                                                           | Every query, plus `useAction` for changes and `useUpload`                                |
| `lib/known-name.ts`                                                                        | The name shown in the public header before the API answers                               |
| `lib/first-page.ts`                                                                        | The page someone asked for before they had an account                                    |
| `lib/types.ts`                                                                             | Types of API answers                                                                     |
| `lib/chat.ts`, `citations.ts`, `files.ts`                                                  | Pure helpers, tested in `tests/`                                                         |
| `lib/pdf-marks.ts`                                                                         | Finds a quote on the pages of a PDF and says where to draw. Pure, tested in `tests/`     |
| `lib/pdf.ts`                                                                               | Opens and draws a PDF with pdf.js, which is loaded only when a page is shown             |
| `scripts/pdf-assets.mjs`                                                                   | Copies the worker and fonts of pdf.js to `public/pdfjs/` before `dev` and `build`        |
| `messages/`                                                                                | All words. Each part is for one area of the site: `chat`, `files`, `landing`             |
| `i18n/`, `proxy.ts`, `components/language-switcher.tsx`                                    | [Languages](../features/languages.md)                                                    |
| `lib/content.ts`                                                                           | The public pages put together from `messages/`, for the page, the Markdown, the JSON-LD  |
| `lib/docs.ts`, `components/marketing/guide.tsx`                                            | The guides under `/docs`, for the page and the Markdown                                  |
| `components/connect-app.tsx`                                                               | The question if an app may read, on `/connect`                                           |
| `components/copy-code.tsx`                                                                 | A command, an address or a key with a copy button                                        |
| `lib/api-text.ts`                                                                          | Errors and stored sentences of the API, in the language of the page                      |
| `lib/pictures.ts`, `public/pictures/`, `e2e/pictures.spec.ts`                              | The pictures of the app, and what takes them again                                       |
| `lib/seo.ts`, `lib/markdown.ts`                                                            | Metadata, JSON-LD, Markdown versions, llms.txt                                           |
| `lib/theme-script.ts`                                                                      | Runs before the first paint. Must stay free of React hooks: the server layout imports it |
| `lib/theme.ts`, `lib/install.ts`                                                           | Theme and install state, client only                                                     |
| `next.config.ts`                                                                           | Rewrites to the API, also for `/mcp`, Markdown rewrites, security headers                |
| `public/email/`                                                                            | The pictures in the API's emails. Old emails link to them, so keep their names           |
| `public/sw.js`, `app/offline.html/route.ts`                                                | Stores only the offline page                                                             |

## Styling

- Tokens are in `app/design-tokens.css`. Dark values are under `[data-theme="dark"]`, so most components
  need no `dark:` classes. Put `data-theme="light"` on paper that stays light in the dark.
- The five `--pen-…` colors are the same in both themes.
- Motion helpers in `app/globals.css`: `enter`, `stagger`, `pop`, `sent`, `shake`, `chip-in`,
  `reading-line`, `hover-highlight`, `highlight-draw`. Animations are switched off for reduced motion.
- Words from a user's file use `font-file` (Newsreader). Everything else uses Schibsted Grotesk.

## Traps

- `useChat` stops its request on unmount, and React mounts twice in development. `chat.tsx` sends the
  first question from a timeout for this reason.
- The React compiler lint rules forbid reading refs while rendering and setting state in effects.
- Only the address in `WEB_URL` may change data, so tests must use port 3000.
- `/share/…` sends no referrer. A browser that goes on from there without a page load says `Origin: null`,
  and the API refuses to change anything. So links on that page are `<a>`, not `<Link>`.
- Any address that is not in `lib/hosts.ts` is someone's own domain and shows shared chats only. `proxy.ts` closes
  the pages there, the rules with `closed` in `next.config.ts` close `/api` and files. A new file that a shared
  chat needs must be added to `OPEN`, and it must not be under `/api`.
- With `notFound()` the server sends an empty page and React draws `not-found.tsx`. A link that is off
  therefore needs scripts to say so, except in the title. A shared chat itself does not. For an address that fits no route,
  Next.js uses `app/global-not-found.tsx` instead, which is a full page.
- A client component finds only the words that a `<Words of={[…]}>` around it sends. Without them it shows
  the key, such as `chat.export`.

## Tests

`tests/` is Vitest for pure helpers, for the words in every language, and for the sentences of the API. `e2e/` is Playwright with accessibility checks: `public.spec.ts`
(themes, story, intro, footer, loading bar, 404 game, SEO, agents, install, offline), `journey.spec.ts` (upload to sign out, memory),
`verify-email.spec.ts` (codes and links, with a stand-in for the API),
`projects.spec.ts` (project scope, dark pages), `source.spec.ts` (the marked line on a PDF page, scans, broken
and deleted files), `chat.spec.ts` (a cut connection, closing the sidebar),
`two-step.spec.ts` (passkeys with Chrome's test device, app codes, backup codes),
`files.spec.ts` (totals over a sheet, pictures of a PDF),
`memory.spec.ts` (a note of the AI, editing, undoing, the switches), `export.spec.ts` (downloading all data), `share.spec.ts` (sharing a chat, the page for strangers), `mcp.spec.ts` (connecting an app, a key, the guide),
`own-domain.spec.ts` (what another domain shows, connecting one with a stand-in for the API),
`languages.spec.ts` (choosing a language, one address for all, signing in, a shared chat in Hindi). `tests/own-domain.test.ts` checks `proxy.ts` for each kind of host.
