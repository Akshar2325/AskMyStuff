# Troubleshooting the website

| You see                                                            | Do this                                                                                                  |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| "The server isn't answering"                                       | The API is not running. Start it and look at its log.                                                    |
| `address already in use`                                           | Another copy is running on port 3000. Stop it, or run `docker compose down`.                             |
| "This request came from an unknown site"                           | Open the site at the address in `WEB_URL`. `127.0.0.1` and `localhost` count as different.               |
| Links or share images point to localhost                           | Set `NEXT_PUBLIC_SITE_URL` and build again.                                                              |
| "There is no shared chat here" on every page                       | The site is open at another address than `NEXT_PUBLIC_SITE_URL`. Set it to this address and build again. |
| No "Install app" prompt                                            | Installing needs https or localhost, and a production build.                                             |
| The 3D paper does not show                                         | The browser has no WebGL 2, or data saver is on. A flat page is shown instead.                           |
| "This PDF could not be drawn here" for every PDF                   | `public/pdfjs/` is missing. Start with `pnpm dev` or `pnpm build`, not with `next`.                      |
| A key such as `chat.export` instead of a word                      | The words are not sent to the browser. Add the part to `<Words of={[…]}>` in the layout.                 |
| No intro and no scroll effects                                     | The device asks for less motion. That is on purpose.                                                     |
| "You're importing a module that depends on `useSyncExternalStore`" | A server file imports a file with React hooks. Keep `lib/theme-script.ts` free of them.                  |

Problems with files, answers or sign-in: [backend troubleshooting](../../../backend/docs/guide/troubleshooting.md).
