# Languages

English, Hindi, Gujarati, Spanish, French, German, Dutch, Brazilian Portuguese, Simplified Chinese and
Japanese. They are listed in `i18n/languages.ts`.

## Which language someone sees

1. The one they chose before, kept for a year in the cookie `NEXT_LOCALE`.
2. Else the language of the browser, if it is one of the ten. Else English.

**The address never says which.** `/privacy` is the same address in every language, so links in emails, the
way back from Google and shared chats need nothing special. `proxy.ts` chooses the language before a page is
shown. For a short time languages had addresses such as `/hi/privacy`. Those lead to `/privacy` and set the
language.

The price is search. Google sends no language, so it reads and lists the English pages only. To be found in
Hindi, the Hindi pages would need addresses of their own again.

The words are our own, so the page asks Chrome not to offer Google Translate (`app/document.tsx`).

## Changing it

The globe is at the top of the public pages, the account pages, shared chats and the first steps. The end of every
public page and Settings list all ten, each written in its own language. The page loads again at the same
address, because fonts, words and the installed app change.

## What is not translated

- What comes from files, and the names of files, projects and chats
- Answers. They follow the language of the question
- Emails, the file that "Export" makes and the ZIP with all data
- The first name of a passkey, such as "Windows computer", because it is stored
- The share image

Some sentences of the API are stored in English, such as "I couldn't find this in your files." The
website shows them in the language of the page (`lib/api-text.ts`). In offline mode the stand-in AI
understands English only.

## Fonts

The two bundled fonts have Latin letters. For Hindi, Gujarati, Chinese and Japanese, the page uses fonts
that the device already has. They are listed in `app/design-tokens.css`, with more room between the lines.

## Files

| File                               | Does                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------- |
| `messages/*.json`                  | The words. [How to translate](../../frontend/messages/README.md)                |
| `i18n/languages.ts`                | The list of languages, and `fileIn()` for files such as `/hi/llms.txt` |
| `i18n/routing.ts`, `proxy.ts`      | The rules above                                                        |
| `i18n/navigation.ts`               | `Link`, `useRouter` and `usePathname` that keep the language           |
| `i18n/words.tsx`, `more-words.tsx` | `<Words of={[…]}>` sends the browser only the words it needs           |
| `i18n/messages.ts`, `request.ts`   | Load a language, for pages and for files such as the sitemap           |
| `lib/api-text.ts`                  | Errors and stored sentences of the API in the language of the page     |
| `components/language-switcher.tsx` | The globe and the list                                                 |
