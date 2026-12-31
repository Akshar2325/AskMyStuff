# The app

What people see after signing in. How each part works inside is described in
[backend/docs](../../../backend/docs/README.md).

| Page              | What it is for                                                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `/app`            | Ask a new question                                                                                                                        |
| `/app/chat/…`     | One chat. Drop files on it to add them                                                                                                    |
| `/app/files`      | Upload, rename, move, process again, delete                                                                                               |
| `/app/files/…`    | One file: summary, outline or sheets, pictures                                                                                            |
| `/app/projects/…` | One project: its files, its chats, a new question                                                                                         |
| `/app/memory`     | What is remembered: read, add, edit, delete, see who wrote it, and switch it or the AI's notes off                                        |
| `/app/feedback`   | Ratings of all answers, for the owner of the site only                                                                                    |
| `/app/settings`   | Security, usage, language, theme, installing, which AI is used, shared links, your own domain, downloading all data, deleting the account |

## Chat

- The files button in the question box limits a chat to some files.
- A diagram can be made larger, saved as a picture, or copied as Mermaid code. Its colors follow the theme.
- A file the AI made has its own line under the answer. A PDF also opens in the browser.
- Under an answer with a sum stands a small table: each number, where it stands in the file, and the result.
- The pencil under the last question changes it and asks it again. Enter sends, Escape cancels.
- The button with lines in the question box makes the next answers short, normal or detailed. The choice stays in
  this browser.
- With two AI models on the server, the question box has a menu to choose one. It counts from the next question on
  and stays chosen in this browser. Under each answer stands the model that wrote it.
- When the AI is too busy, three small pages in a queue and a sentence say that it takes longer.
- In a long chat, a line shows which older messages the AI only knows as a summary.
- Drag the left edge of the source to make it wider or narrower, or use the arrow keys on it. The width stays in
  this browser, and the chat always keeps its room.
- The two buttons at the top of the source make it as large as the chat and close it.
- A paper plane flies from the number to the source, and back when you close it. Not for people who ask for less
  motion.
- Under an answer stand the first three sources. "Show all" opens a box with all of them, by file. On paper and in
  an export none is left out.
- Each yellow number opens the source next to the chat. For a PDF it shows the real page with the line
  marked, and "Text" shows the passage as it was read. Rows of a sheet are a small table with the used rows
  marked, a picture is shown itself, and other files have the text.
- Pictures and diagrams that an answer rests on stand small under it. One opens large, with its source and a
  download.
- "Based on one passage that matches only loosely" under an answer asks you to open its only source and check.
- A page can be turned and zoomed. "Open the original" shows the PDF in a new tab.
- If the answer sums up a passage in other words, the whole passage is marked in a paler way with a bar beside
  it, and a sentence says so. A scan cannot be marked, because it has no text.
- Under the newest answer are questions to ask next.
- The microphone writes what you say into the question box. The browser does this, in the language of the
  website or the one set in Settings. Firefox cannot, so the button is not there.
- "Compare two files" on a new chat puts two files side by side.
- The steps above an answer show what was searched and read, and how long it took.
- "Memory updated" under an answer shows what the AI added, changed or removed in memory. Each line can be
  undone or edited there.
- An answer can be stopped, copied, asked again and rated.
- Search all chats with Ctrl+K (⌘K on a Mac) or "Search chats" in the sidebar.
- Rename, pin, export or delete a chat with the dots next to its name.
- "Share" above a chat makes a link to a read-only copy. It says what others will see, updates the copy
  and turns the link off. A chat with a link has a small sign in the sidebar. With a domain of your own it
  offers that address too, and a short name for it
  ([how it works](../../../backend/docs/features/sharing.md#on-a-domain-of-ones-own)).
- "Export" above a chat saves it as Markdown, or as a PDF through the print window, always in light.

"Add a web page" under the upload box takes an address and adds the text of that page.

## Projects

A project is a folder for one topic. Its chats use only its files. Make one with the plus next to
"Projects" in the sidebar. Files dropped into a project chat go into that project.

## Sidebar

Close or open it with Ctrl+B (⌘B on a Mac) or the button at its top. Drag its edge to make it wider.
Closed, it leaves a small bar with the logo, a new chat, files, memory, projects, recent chats, the theme
and your account.

## Accounts

Sign-up, sign-in, forgotten password and, once its keys are set, "Continue with Google". On these pages
the sheet of paper turns face down while a password is typed. If the API can send email, new people first
enter the code from `/verify-email`. They see `/onboarding` once, and then the page they first asked for.

"Use a passkey" signs in without a password. Browsers that can also offer passkeys in the email field.
With two-step login on, `/sign-in/two-step` asks for a passkey or a code. A backup code works there and in
the password field, and leads to `/reset-password`.

Settings, Security turns two-step login on and off. A change there asks "Confirm it's you" if the sign-in is
older than ten minutes. New backup codes can be copied, downloaded and printed, and the window closes only
after "I have saved them". An older account whose address was never checked gets a code by email before its
first method. "This wasn't me" in an email about a change leads to `/not-me`. What it all does: [Accounts](../../../backend/docs/features/accounts.md#two-step-login).

## Connected apps

Settings, Connected apps has the address for Claude, ChatGPT, Cursor and other apps, every app and key that can
read the account, and "Make a key". A key is shown once, and the window then closes only with "Done".
`/connect` is where an app sends people. It shows the app and what it may read, and nothing happens before a
button is pressed. Someone who is signed out signs in first and comes back, also after signing up.
How it works: [MCP server](../../../backend/docs/features/mcp.md).

## Your data

"Download my data" in Settings saves everything as one ZIP. The button shows how far it is, also after
visiting another page of the app. Closing the tab stops it.

## Motion

Small and always an answer to something: a question flies up from its box, a source number stamps in,
a tick pops. It is all CSS. Three.js and GSAP are never loaded here.
