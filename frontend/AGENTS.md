<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## The project

The website of AskMyStuff, a chatbot that answers only from the user's uploaded files. Next.js 16,
React 19, Tailwind 4 and pnpm. The API in `../backend` does the work. Run every command from this folder.

Read first:

- [docs/agents/website-map.md](../docs/agents/website-map.md): what every page, component and helper does
- [docs/agents/website-flows.md](../docs/agents/website-flows.md): the landing page, a page change, a request, a question
- [docs/agents/website-recipes.md](../docs/agents/website-recipes.md): how to add a page, public text, a request or motion

## Rules that must hold

1. **Three.js, GSAP and Lenis stay on the landing page.** The app uses CSS for motion.
2. **Everything works with reduced motion**, in light and dark, and on a phone 375 pixels wide.
3. **Words for people live in `messages/en.json` only**, in all parts of the site. Show them with
   `useTranslations()`. The Markdown and the structured data read them too. Lint finds text in components.
   Errors are shown with `useErrorText()`, never with `error.message`.
4. **The browser never talks to the API's own address.** Requests go to `/api/v1` through `lib/api.ts`.
5. **Hiding something is not security.** The API checks every request. Never add a secret or a key here.
6. `lib/theme-script.ts` stays free of React hooks, because the server layout imports it.
7. `Link`, `useRouter` and `usePathname` come from `@/i18n/navigation`, so people stay in their language.
8. No refs while rendering and no state set directly in effects. The lint rules check it.

## Design system

- Follow `DESIGN.md` in this folder for color, type, spacing, shapes and components. Its project notes come first.
- Use the tokens in `app/design-tokens.css` through Tailwind classes. Never hard-code hex, px or font values.
- Read a finished page before building another, and reuse its header, buttons and components.
- Set words that come from a user's file in `font-file`, and everything else in `font-sans`.

## Before you say it is done

```bash
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test
```

For anything a user can see, also run `pnpm test:e2e` ([how](../docs/guide/develop-website.md)). Update the page in
`../docs/` that describes what you changed.
