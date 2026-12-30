# Recipes for the website

## Add a public page

1. Put the words in `lib/content.ts` and the page in `app/(site)/`, with `publicPage()` for its metadata.
2. Add the Markdown route, a line in `llmsTxt()`, the `sitemap.ts` entry and the path in the
   `next.config.ts` rewrite.
3. Add the path to the lists in `e2e/public.spec.ts`.

## Add a page to the app

Put it in `app/app/<name>/page.tsx`, wrap it in `Page`, link it in `sidebar.tsx`, and add it to the dark
accessibility test in `e2e/projects.spec.ts`.

## Use a new endpoint

Add its type in `lib/types.ts` and the call in `lib/queries.ts`. Changes go through `useAction` with the
lists to refresh. The endpoint itself: [backend recipes](../../../backend/docs/agents/recipes.md).

## Change public words

Only in `lib/content.ts`. The page, the Markdown and the structured data read it. `tests/public-text.test.ts`
checks they agree.

## Add a color or a pen

Colors go in `app/design-tokens.css`, with a value for the dark theme. The five `--pen-…` colors are the
same in both themes and are shared by the intro, the name in the footer, the loading bar and the game.
`components/marketing/letters.ts` decides which letter gets which pen.

## Add motion

In the app, add a CSS utility in `app/globals.css`. On the landing page, use a `data-fx` name from
`scroll-effects.tsx`. Check it with reduced motion switched on: the page must work without it.

## Change the 404 game

See [the game](../features/not-found.md). The rules are in `components/not-found/run.ts`, and
`tests/run.test.ts` proves that every run can be won.
