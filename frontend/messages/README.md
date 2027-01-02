# The words of the website

One file for each language, named after its code (`hi.json` is Hindi). `en.json` is the original. The
others have the same keys in the same order. A file that is only `{}` waits for its translation, and the
site shows English until then. How to add text to a page:
[recipes](../../docs/agents/website-recipes.md#add-or-change-words).

## What the app is

AskMyStuff is a chatbot. People upload files, ask questions, and get answers that come only from those
files. Each claim has a small yellow number that opens the exact line in the file. When the files do not
cover a question, the app says so instead of guessing.

## Tone

Write the way a careful native writer would say it to one person: short, plain and friendly. Translate the
meaning and not the words. Use the polite form that websites use in your language (`आप`, `તમે`, `usted`,
`vous`, `Sie`, `u`, `você`, `您`, です/ます). No slang, no exclamation marks, no emoji, and no promise that the
English does not make. The privacy notice and the terms must say exactly what the English says.

## Leave as it is

- Names: `AskMyStuff`, `Google`, `Google Authenticator`, `Microsoft Authenticator`, `1Password`, `Gemini`, `DeepSeek`, `MegaSeek.dev`,
  `Groq`, `Vercel`, `Custom Domain API`, `Caddy`, `Let’s Encrypt`, `Cloudflare`, `GoDaddy`, `Namecheap`, `Hostinger`, `Fernhill`, `GitHub`, `LinkedIn`, `Chrome`, `Edge`, `Safari`, `Android`, `iPhone`, `iPad`, `Mac`
- `DNS`, `HTTPS`, record types such as `CNAME` and `TXT`, `chat.example.com`, and the English names in the menus
  of the DNS providers
- `PDF`, `DOCX`, `XLSX`, `XLS`, `CSV`, `TSV`, `PPTX`, `HTML`, `PNG`, `JPG`, `WebP`, `Word`, `Excel`, `PowerPoint`, `Mermaid`, `TXT`, `MD`, `Markdown`, `ZIP`, `QR`, `API`, `ATP`, `NADH`, `HMAC-SHA256`, `UTC`, `MB`,
  file names such as `rental-agreement.pdf`, and `GEMINI_API_KEY`
- Everything in braces: `{name}`, `{count, number}`. You may move it in the sentence.
- Tags such as `<link>…</link>`. Translate the words between them, and keep the tag around the words that
  are pressed. `<heart></heart>`, `<maker></maker>` and `<mark></mark>` stay empty, because a picture, a
  name and a quote go there.
- The keys on the left, also in `errors`, `appErrors` and `saved`.

## Choices inside a text

`plural` has a sentence for each form of a number. Use the forms of your language: Japanese and Chinese
need only `other {…}`. `#` is the number.

```
"found": "{count, plural, one {# chat} other {# chats}}"
```

`select` has a sentence for each case. Keep the words before the braces, and translate each sentence.

```
"code_expired": "{reason, select, tries {Too many wrong codes. Send a new one.} other {This code has expired. Send a new one.}}"
```

A straight `'` directly before a brace or a tag hides it. Use `’` in your text.

## Room

| Place                                                                                                | At most                             |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Buttons, menu items and links in a list                                                              | 1.5 times the English               |
| `header.*`, `share.action`, `chat.export`, `onboarding.skip`, `security.app.setUp`, `files.status.*` | 16 letters, 7 in Chinese/Japanese   |
| `pdf.page`, `pdf.text`                                                                               | 8 letters, 4 in Chinese/Japanese    |
| `landing.title`                                                                                      | 55 letters, 24 in Chinese/Japanese  |
| `meta.*.title`, `meta.site.title`                                                                    | 60 letters, 30 in Chinese/Japanese  |
| `meta.*.description`                                                                                 | 155 letters, 75 in Chinese/Japanese |

## Texts that must agree

- A button that is named in another text, in quotation marks, has the same words there: `share.action`,
  `export.action`, `install.action` and `files.again`. A test checks it.
- `saved.notFound` and `landing.refusal.answer` say the same: the answer the app gives when the files do not
  cover a question. It is the promise of the product, so make it plain and calm. `saved.offTopic` is the
  answer to a request that has nothing to do with files.
- `install.*` names menus of the browsers. Use the words that Safari and Chrome show in your language.
- “remember that…” in `memory.about.empty` is what someone would type in a chat.

## Words with more than one meaning

| Key                                                     | Means                                                                                                                            |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| file, passage, source, project, memory                  | The five things of this app. Use one word for each of them everywhere                                                            |
| two-step login, passkey, authenticator app, backup code | Use the words of Google or Apple in your language. A passkey signs you in with a fingerprint or a face                           |
| `landing.title`                                         | "The line" is a line of text in the file, and "proves" means that the answer can be checked                                      |
| `shell.label`, `settings.app`                           | The app itself, as opposed to the public website                                                                                 |
| `shell.pinned`, `pin`, `unpin`                          | Keep a chat at the top of the list                                                                                               |
| `shell.search.recent`                                   | Heading over the newest chats                                                                                                    |
| `chat.box.used`                                         | "180 of 200 questions used today"                                                                                                |
| `chat.source.page`                                      | "Page 2", the place in a file. Also used in the middle of a line: "Page 2, Deposit"                                              |
| `chat.weak`                                             | A mild warning: only one passage supports the answer, and it does not fit well. Not that it is wrong                             |
| `chat.compare.question`, `questionOn`, `chat.suggest`   | Sent to the AI as the question of the user, so write them as the user would                                                      |
| `steps.*.running`, `steps.*.done`                       | What the app does now, and what it has done: "Searching", "Searched"                                                             |
| `files.status.uploaded`                                 | "Waiting": the file is there and waits for its turn                                                                              |
| `files.status.parsing`                                  | "Reading": the app reads the file                                                                                                |
| `inside.*`                                              | What is in a file besides its text: pictures, diagrams, and the sheets of a table. "Row" is a row of a sheet, not a line of text |
| `inside.seen`                                           | Heading over a description that an AI wrote, so that nobody takes it for words of the file                                       |
| `pdf.view`                                              | Two views of a source: the picture of the page, or its text                                                                      |
| `share.outdated`, `share.current`                       | A link shows a copy of the chat. It does not change when the chat goes on                                                        |
| `sharedChat.*`                                          | Read by strangers who may not know the app                                                                                       |
| `sharedChat.waking`                                     | A small free server sleeps when nobody uses it, and needs a minute to start                                                      |
| `security.codes.text`                                   | "8 of 10 left"                                                                                                                   |
| `security.on`                                           | "Something only you have" is a device                                                                                            |
| `auth.reset.introNew`, `introFirst`                     | After a backup code: someone with a password chooses a new one, someone who used only Google a first one                         |
| `auth.reset.olderChanges`                               | Shown after "This wasn’t me": changes before the one that was just taken back. Each had its own email                            |
| `notMe.*`, `auth.reset.introNotMe`                      | Reached from an email that tells about a change to the account. The person did not make that change                              |
| `security.verifyFirst`                                  | Asked once, before the first passkey or authenticator app                                                                        |
| `export.*`                                              | Everything the person has here, as one ZIP file                                                                                  |
| `feedback.score`                                        | "75% good of 4, 2.1 s on average": three of four ratings were good                                                               |
| `notFound.title`                                        | A joke: the page with the number 404 has run away. The game shows it running home                                                |
| `crash.title`                                           | A joke: the page is made of paper and was crumpled                                                                               |
| `paper.*`                                               | Pages of the three sample files: a flat lease, biology notes, and a handbook of a booking API                                    |
| `paper.*.line`                                          | The marked part of a paragraph. `lead`, `line` and `rest` are read as one text                                                   |
| `footer.madeBy`                                         | "Made with ♥ by Akshar Bhesaniya"                                                                                                |
| `saved.*`, `errors.*`, `appErrors.*`                    | Sentences of the API. Say what happened and what to do, without blame                                                            |

`pnpm test` finds missing keys, lost values and tags, broken braces, and buttons that are named wrongly.
