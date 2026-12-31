# The 404 page and its game

Every address that does not exist shows "Page 404 ran away", a way back, and a small game. The server
answers with status 404, and search engines are told not to list the page.

## How to play

A sheet of paper runs across a desk. Jump over the erasers, pencils and books.

| Do               | With                                  |
| ---------------- | ------------------------------------- |
| Jump             | A tap, a click, space or the up arrow |
| Jump higher      | Press again in the air                |
| Make a small hop | Let go early                          |
| Come down fast   | The down arrow                        |

Yellow lines are worth 10 points. The goal is 404 points, which takes about 40 seconds. After that the
run goes on until the page crumples. The best score is kept in the browser and sent nowhere.

It starts slowly with erasers only. Pencils come after 40 points and books after 90. The gap between two
things is always long enough to land and jump again, which `tests/run.test.ts` checks by playing 40
runs.

## Where it is

| File                                | Does                                                                |
| ----------------------------------- | ------------------------------------------------------------------- |
| `app/global-not-found.tsx`          | The page. Loads the game separately, so other pages do not carry it |
| `components/not-found/run.ts`       | The rules: speed, jumping, points, what comes next. No drawing      |
| `components/not-found/draw.ts`      | Draws the page, the desk and the flying scraps on a canvas          |
| `components/not-found/page-run.tsx` | Keys and taps, the loop, the words and buttons                      |

To make it easier or harder, change the numbers at the top of `run.ts` and run `pnpm test`.
