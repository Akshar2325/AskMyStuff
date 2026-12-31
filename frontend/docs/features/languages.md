# Languages

English, Hindi, Gujarati, Spanish, French, German, Dutch, Brazilian Portuguese, Simplified Chinese and
Japanese. They are listed in `i18n/languages.ts`.

## Which language someone sees

1. The one in the address: `/hi/privacy`. English has no prefix, so its addresses are the old ones.
2. For an address without a language: the one that was chosen before, kept for a year in the cookie
   `NEXT_LOCALE`.
3. Else the language of the browser, if it is one of the ten. Else English.

`proxy.ts` decides this before a page is shown. That is why links in emails and the way back from Google
need no language, and why a shared chat has one link for everyone: each visitor reads the page around it in
their own language. A search engine sends no language of its own, so it gets the address it asked for.

## Changing it

The globe is at the top of the public pages, the account pages, shared chats and the first steps. The end of every
public page and Settings list all ten, each written in its own language. The page and everything after `?`
stay the same. It is a full page load, because fonts, words and the installed app change.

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

| File                               | Does                                                               |
| ---------------------------------- | ------------------------------------------------------------------ |
| `messages/*.json`                  | The words. [How to translate](../../messages/README.md)            |
| `i18n/languages.ts`                | The list of languages, and `pathIn()` for an address in a language |
| `i18n/routing.ts`, `proxy.ts`      | The rules above                                                    |
| `i18n/navigation.ts`               | `Link`, `useRouter` and `usePathname` that keep the language       |
| `i18n/words.tsx`, `more-words.tsx` | `<Words of={[…]}>` sends the browser only the words it needs       |
| `i18n/messages.ts`, `request.ts`   | Load a language, for pages and for files such as the sitemap       |
| `lib/api-text.ts`                  | Errors and stored sentences of the API in the language of the page |
| `components/language-switcher.tsx` | The globe and the list                                             |
