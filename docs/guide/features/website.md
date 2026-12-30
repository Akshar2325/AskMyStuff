# Website

## Light and dark

It follows the device until you choose one with the sun or moon button, or in Settings. The choice is
kept in the browser.

## Landing page

The sheets of paper follow the scroll: a pile, an open book, paper planes, a spiral and a ring. Turn the
pages with the arrows or by dragging. Scrolling through the questions turns to the page with each
answer. Three.js and GSAP load only on this page. People who ask their device for less motion get no
scroll effects, and browsers without 3D get a flat page.

When the page is loaded or reloaded, a two-second intro writes the name, marks it and lifts to show the
page. It does not play when you come back by a link or open a section directly.

At the very bottom, the name of the app fills the page. The cursor (or a finger) inks it like a
highlighter, and the ink dries. The maker's name and links are `MAKER` in `frontend/lib/content.ts`.

## Install as an app

"Install app" is at the bottom of the landing page, in the phone menu and in Settings. In Chrome and Edge it installs right
away. In Safari it explains the steps. The app needs a connection. Without one it shows a short offline
page, and no files or chats are stored on the device.

## Search engines and AI agents

| Address | What it is |
|---|---|
| `/llms.txt` (also `/llm.txt`) | Short index for AI agents |
| `/llms-full.txt` | All public pages in one text file |
| `/index.md`, `/privacy.md`, `/terms.md` | Each public page as Markdown |
| `/robots.txt`, `/sitemap.xml` | For search engines |

A request for a public page with `Accept: text/markdown` gets the Markdown version. The home page has
structured data (site, app, how-to and questions). Password reset, onboarding and the app
itself are kept out of search results.

All public words live in `frontend/lib/content.ts`, so the page, the Markdown and the structured data
always say the same. Set `NEXT_PUBLIC_SITE_URL` before building, or links point to localhost.
