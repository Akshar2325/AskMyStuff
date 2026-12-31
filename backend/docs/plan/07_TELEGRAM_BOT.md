# Telegram bot: ask your files from your phone

**Status: planned, not built.**

## What people can do

- Connect their Telegram account once, from Settings.
- Ask in the chat with the bot and get the same answer as on the website, with its sources.
- Send a PDF, DOCX, TXT or MD to the bot to add it to their files.
- Choose a project with `/project`, start over with `/new`, disconnect with `/stop`.

## How it works

1. **Connect.** Settings makes a one-time link, `https://t.me/<bot>?start=<token>`. The token is random, stored
   hashed, and valid for ten minutes. `/start <token>` ties the Telegram user id to the account. Nobody types
   a password into Telegram.
2. **Messages.** Telegram calls `POST /api/v1/telegram/webhook`. The request must carry the secret header set
   with `setWebhook`. The API answers 200 at once and works in the background.
3. **Answers.** The same `_Turn` as the website: same limits, scope, citation check and refusal. The text is
   sent when it is checked, not while it streams, because an unchecked answer could not be taken back. Until
   then the bot shows "typing".
4. **Sources.** Numbers in the text, the quoted sentences below it, and a button that opens the chat on the
   website. Answers over 4,096 characters are split between paragraphs.
5. **Chats.** Each conversation is a normal chat, so it is on the website too.

## Data

| Table | Columns |
|---|---|
| `telegram_links` | `user_id` (unique), `telegram_id` (unique), `thread_id`, `project_id`, `created_at` |
| `telegram_link_tokens` | `token_hash`, `user_id`, `expires_at` |
| `telegram_updates` | `update_id`, `created_at`, kept for a day |

All with row level security, and removed with the account.

## Settings

`TELEGRAM_BOT_TOKEN` from @BotFather and `TELEGRAM_WEBHOOK_SECRET`. Without them the section in Settings is
not shown.

## What to watch

- **Repeated messages.** Telegram sends an update again when the API is slow, which happens when Render's
  free plan has to wake up. `telegram_updates` makes each one count once.
- **Privacy.** Bot chats are not end-to-end encrypted, so Telegram can read the questions, the answers and
  the quotes. Say this before connecting and in the privacy notice.
- **A lost phone.** Settings can disconnect at any time. Connecting needs a recent sign-in, like the other
  security settings.
- **Groups.** The bot answers in private chats only. In a group, everyone would see one person's files.
- **File size.** Bots can download files up to 20 MB. Our own limit is lower.
- **Formatting.** Escape everything from files and answers before it goes out as Telegram HTML.

## Steps

1. Tables, connecting and disconnecting, the webhook with its checks. Test with a fake Telegram.
2. Questions and answers with sources.
3. Files sent to the bot.
4. Projects and the command menu, in the languages of the website.

## To decide before building

- The name and picture of the bot.
- Whether voice messages should work. They would need speech to text on the server, which is a new service.
