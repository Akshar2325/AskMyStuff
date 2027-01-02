# Recipes for the website

## Add a public page

1. Put the words in `messages/en.json`, the title and description in `meta`, and the page in
   `app/[locale]/(site)/`, with `publicPage()` for its metadata.
2. Add the Markdown route, a line in `llmsTxt()`, the `sitemap.ts` entry, the paths in `next.config.ts` and
   the path in `proxy.ts`.
3. Add the path to the lists in `e2e/public.spec.ts`.

## Add a page to the app

Put it in `app/[locale]/app/<name>/page.tsx`, wrap it in `Page`, link it in `sidebar.tsx`, and add it to the dark
accessibility test in `e2e/projects.spec.ts`. Outside the app, a page with a `[param]` goes next to
`(site)/` and not into it: that folder only has pages that are known before the build.

## Use a new endpoint

Add its type in `lib/types.ts` and the call in `lib/queries.ts`. Changes go through `useAction` with the
lists to refresh. Each new error code needs a text in `messages/en.json`: in `errors` if someone can
meet it before signing in, else in `appErrors`. The endpoint itself:
[backend recipes](api-recipes.md).

## Add or change words

1. Add the text to `messages/en.json`, in the part for that area. Write whole sentences. Values are
   `{name}`, numbers `{count, number}`, and amounts have a `plural`. A link inside a sentence is a tag.
2. Show it. A new part must also be named in the `<Words of={[…]}>` of the layout, for the browser. A page
   that few people see gets a part and a layout of its own, like `verify` and `twoStep`.

   ```tsx
   const t = useTranslations("files");
   t("options", { name: file.name });
   t.rich("notReady", { link: (text) => <Link href="/app/files">{text}</Link> });
   ```

3. Dates and numbers outside a sentence: `useFormatter()`.
4. `pnpm lint` finds text left in a component, `pnpm typecheck` a wrong key or a missing value (after
   `next typegen`, which it runs first), and `pnpm test` a language that lacks the new key.
5. Put the translation in the other files of `messages/`. A word that can be misread gets a line in
   [messages/README.md](../../frontend/messages/README.md).

## Add a language

Add a line to `i18n/languages.ts` and a file to `messages/`. For a script without Latin letters, add its
fonts in `app/design-tokens.css`.

## Add a color or a pen

Colors go in `app/design-tokens.css`, with a value for the dark theme. The five `--pen-…` colors are the
same in both themes and are shared by the intro, the name in the footer, the loading bar and the game.
`components/marketing/letters.ts` decides which letter gets which pen.

## Add motion

In the app, add a CSS utility in `app/globals.css`. On the landing page, use a `data-fx` name from
`scroll-effects.tsx`. Check it with reduced motion switched on: the page must work without it.

Animate only `transform`, `translate`, `rotate`, `scale` and `opacity` when something large moves. Anything else, such as
`clip-path` or `height`, is drawn again for every frame. Give one element one animation for each property: two
animations of `transform` also fall back to the main thread. To check, record the page in the Performance panel of Chrome with
the CPU slowed down 4 times.

## Change the 404 game

See [the game](../features/not-found.md). The rules are in `components/not-found/run.ts`, and
`tests/run.test.ts` proves that every run can be won.

## Add a guide under /docs

1. Write it in `lib/docs.ts` as a `Guide`: sections with text, steps, code and terms. The words go in `docs` in
   every file of `messages/`. Add it to `guides`, which feeds the page `/docs` and its Markdown.
2. Add `app/[locale]/(site)/docs/<name>/page.tsx` and `app/[locale]/docs/<name>.md/route.ts`, like those of `mcp`.
3. Add the name to `GUIDES` in `next.config.ts`, to `app/sitemap.ts` and to `llmsTxt` in `lib/markdown.ts`.
