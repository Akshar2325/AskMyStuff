# Landing page and website

## Light and dark

It follows the device until you choose one with the sun or moon button, or in Settings. The choice is
kept in the browser.

## Landing page

The sheets of paper follow the scroll: a pile, an open book, paper planes, a spiral and a ring. Turn the
pages with the arrows or by dragging. Scrolling through the questions turns to the page with each
answer. Three.js, GSAP and Lenis load only on this page. People who ask their device for less motion get no
scroll effects, and browsers without 3D get a flat page.

**Smooth on slow devices too.** The mouse wheel glides (Lenis), unless the device is too slow for it. Fingers, the keyboard and links scroll the way the
browser does it. The 3D scene starts after the intro, draws only while it can be seen, and gets a little less sharp when
a device draws fewer than 42 frames a second.

**Intro.** When the page is loaded or reloaded, ten colored cards tumble in, line up as the name, grow
until they cover the screen and slide apart. It takes two and a half seconds. A click, a key or
scrolling skips it. It does not play when you come back by a link or open a section directly. It only moves
`transform`, `translate` and `opacity`, which the graphics card does alone, so a busy page does not make it stutter.

**How far down you are.** A thin line along the top grows with the scroll, in the five pen colors. The
page in the browser tab's icon fills with yellow at the same time. The rest of the browser's own bar is
off limits for websites.

**The end of the page.** The name of the app fills the width, sunk into the bottom edge so that 60% of
the letters shows (`SHOWN` in `components/marketing/ink-wordmark.tsx`). The cursor or a finger inks each
letter with its own color, the letters climb out to meet it, and the ink dries. The maker's name and
links are `MAKER` in `lib/content.ts`.

## Loading bar

Going to another page draws a bar along the top. Every fifth of the way is another pen color, and a
small page at the tip carries the percentage. Browsers do not tell how much of a page is left, so the
number is an estimate until the page is there.

## Install as an app

"Install app" is at the bottom of the landing page, in the phone menu and in Settings. In Chrome and Edge it installs right
away. In Safari it explains the steps. The app needs a connection. Without one it shows a short offline
page, which loads the real page again when the connection is back. No files or chats are stored on the
device. After a change to `app/offline.html/route.ts` or to its words (`offline` in `messages/`), raise
the number in `public/sw.js`.

## Search engines and AI agents

| Address                                                                                                | What it is                        |
| ------------------------------------------------------------------------------------------------------ | --------------------------------- |
| `/llms.txt` (also `/llm.txt`)                                                                          | Short index for AI agents         |
| `/llms-full.txt`                                                                                       | All public pages in one text file |
| `/index.md`, `/tour.md`, `/docs.md`, `/docs/mcp.md`, `/docs/own-domain.md`, `/privacy.md`, `/terms.md` | Each public page as Markdown      |
| `/robots.txt`, `/sitemap.xml`                                                                          | For search engines                |

The first three rows exist in every language, such as `/hi/llms.txt`. Only files have such addresses.

A request for a public page with `Accept: text/markdown` gets the Markdown version. The home page has
structured data (site, app, how-to and questions). Password reset, onboarding and the app
itself are kept out of search results. So are shared chats, with `noindex` in the page and in a header.
`robots.txt` does not mention them, because a search engine that may not open a page cannot see that it
should not be listed.

**Image search.** The landing page draws its paper and cards with code, and a search engine sees no picture in
that. So `/tour` shows the app in real pictures, and the landing page shows three of them. Each has a file name
and a description that say what is on it, and is named in the sitemap and in the structured data
(`lib/pictures.ts`). After a change to the look of the app, take them again and look at each:

```bash
PICTURES=1 pnpm test:e2e pictures
```

Search engines list each page once, in English, because a page has one address in all
[languages](languages.md). The share image has English words in every language.

The page, the Markdown and the structured data are made from the same words in `messages/`, so they
always say the same. Set `NEXT_PUBLIC_SITE_URL` before building, or links point to localhost.
