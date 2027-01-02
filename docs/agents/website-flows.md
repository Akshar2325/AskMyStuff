# Flows in the website

## Which language a page has

1. `proxy.ts` looks at the cookie, then at the browser. It shows `app/[locale]/…` in that language and
   leaves the address as it is. A page is made once for each language and cached under that inner path.
2. `i18n/request.ts` loads the words of that language on the server. Server components read them with
   `getTranslations()` or `useTranslations()`.
3. `<Words of={["chat", "files"]}>` in a layout sends parts of them to the browser, for the client
   components inside it.

## Opening the landing page

1. `HEAD_SCRIPT` in `lib/theme-script.ts` runs before the first paint. It sets `data-theme`, and
   `data-intro` if `/` itself was loaded and motion is allowed.
2. `data-intro` shows the intro, which is CSS in `app/globals.css`. `intro.tsx` removes the attribute
   when it ends, or when someone clicks, scrolls or presses a key, and sends `introend`.
3. `story.tsx` loads the 3D scene when the browser is idle. `paper-scene.tsx` draws the pages at once, and starts
   WebGL after `introend`, because that keeps the graphics card busy for a moment. `story.tsx` measures the chapters on scroll and writes a number like 1.5 into
   a ref. On each frame `paper-stage.ts` asks `blendAt` which two shapes each sheet is between, blends
   their pose and bend, and adds the turning and lifting of the active page. React state changes only
   when the chapter or the active page changes.

## Going to another page

1. Next.js calls `onRouterTransitionStart` in `instrumentation-client.ts` for links, `router.push` and
   the back button. It sends a `pagestart` event.
2. `components/page-progress.tsx` starts the bar. The number is an estimate, because no browser tells
   how much is left.
3. When `usePathname` changes, the bar runs to 100% and fades. It gives up after 15 seconds.

A link to a section of the same page does not start it.

## A request to the API

1. Components use the hooks in `lib/queries.ts`, which call `api()` in `lib/api.ts`.
2. The browser asks its own address, `/api/v1/…`. `next.config.ts` passes that on to the API, so the
   session cookie stays first-party.
3. An error becomes an `ApiError` with a code. `useErrorText()` in `lib/api-text.ts` says it in the
   language of the page. Changes go through `useAction`, which shows the error and refreshes the lists they
   touch.

## A question

1. `start-chat.tsx` creates a thread, keeps the question with `holdFirstQuestion` and opens the chat.
   `chat.tsx` sends it. In an existing chat, `chat.tsx` sends directly.
2. The text streams in through `useChat`. Then the `data-answer` part arrives with the checked text and
   its citations, and replaces the streamed text.
3. A source number opens `passage-panel.tsx`. For a file without pages it loads the passage and highlights
   the sentence. For a PDF it draws the page:
   - `useOriginal` downloads the file and `lib/pdf.ts` opens it with pdf.js in a worker.
   - `lib/pdf-marks.ts` looks for the quotes on the pages of the passage. It compares only letters and
     digits, because the API (pdfium) and pdf.js read spaces, hyphens and ligatures differently.
   - No quote, or a quote that is not there: the whole passage is marked instead.
   - The page is drawn first, then the marks, because measuring a part of a line needs the fonts of the page.
   - After each drawing the page is cleaned up. pdf.js would keep the pictures of every page, 15 MB for a scan.
4. Reopening a chat with an unanswered question reconnects to the active stream. So does an answer that
   ends without its `data-answer` part, because then the connection was cut. After that the chat shows
   its saved messages. Stop explicitly cancels generation.

What the API does in between: [backend flows](api-flows.md).

Project chats appear underneath their project in the sidebar. Long titles are truncated to fit.
On desktop, drag the sidebar edge or focus the separator and use the arrow keys to resize it.
Ctrl+B (⌘B on a Mac) or the button at the top closes and opens it. On a phone the same keys open the
menu. The browser remembers the width and whether it is closed.

## Verifying an email

`/verify-email` shows the code page while `account.email_check_due` is true. It asks for the account every
five seconds, so it also moves on when the check is done in another tab or browser. With `?token=` it is
the page behind the button in the email. It sends the token only where the waiting account is signed in, and
there by itself. Everywhere else it changes nothing and says to type the code, because the account may
belong to a stranger who used this address.

`gate.tsx` keeps the page a signed-out person asked for (`lib/first-page.ts`), and onboarding ends there.

## A shared chat

`/share/[token]` is the only page with data from the API that is drawn on the server. `lib/shared-chat.ts`
asks the API directly, passes the visitor's address along and keeps nothing. The answer is drawn with
`components/answer-text.tsx`, like in the app. A source number is a button with `popoverTarget`, so the
browser opens the quoted line by itself, without scripts.

When the API gives no answer, or a proxy answers for it with 502, 503 or 504, the page says that the server
is waking up. `components/while-waking.tsx` then asks again with growing pauses for about two minutes. It
refreshes the page and does not load it anew, so the tries are counted to the end. Any other problem gets a
calm notice with "Try again".

## Who may see the app

`gate.tsx` asks for the account and sends signed-out people to `/sign-in?next=…`, and people who still
have to verify their email to `/verify-email`. `shell.tsx` sends new people to `/onboarding`. This only
decides what is shown. The API checks every request itself.
The public header checks the same account. For signed-in people, their name links to the app.
The browser remembers the name (`lib/known-name.ts`), so the header is complete before the API answers.
