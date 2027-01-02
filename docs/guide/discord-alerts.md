# Alerts in Discord

The API can write to your Discord server when something breaks: what failed, why, where in the code, and
what to do. It takes about five minutes to set up. Without it, nothing is sent and everything else works.

**You need no bot and no bot token.** A *webhook* is enough: a secret address that can only write to one
channel.

## 1. Make the channels

In your server, make a category **AskMyStuff** with two text channels:

| Channel | What comes there | Notifications |
|---|---|---|
| `#askmystuff-errors` | What you have to look at: an error in the code, a key that does not work, a database that does not answer or is almost full, emails that are not sent | On |
| `#askmystuff-warnings` | What usually passes by itself: the AI is overloaded, its free quota is used up, another service is slow | Muted |

1. Press **+** next to the category, and choose **Text**.
2. Turn on **Private Channel**, so that only you and your team can read it.
3. Mute the second one: right-click the channel → **Mute Channel** → **Until I turn it back on**.

One channel is enough too. Then leave out the second address below, and everything goes to the first.

## 2. Make a webhook for each channel

1. Move the mouse over the channel and press the gear, **Edit Channel**.
2. **Integrations** → **Webhooks** → **New Webhook**.
3. Call it `AskMyStuff`, and press **Copy Webhook URL**.
4. Do the same for the other channel.

An address looks like `https://discord.com/api/webhooks/123…/abc…`. **Treat it like a password:** whoever has
it can write to your channel. If it gets out, delete the webhook in Discord and make a new one.

## 3. Add them in Render

Your API service → **Environment**:

| Name | Value |
|---|---|
| `DISCORD_ERRORS_WEBHOOK` | The address of `#askmystuff-errors` |
| `DISCORD_WARNINGS_WEBHOOK` | The address of `#askmystuff-warnings` |

Save, and wait until the service is live again. They do not belong in Vercel.

## 4. Try it

Put the same two lines into `.env` on your computer, and run:

```bash
cd backend
uv run python -m app.alerts
```

"This is a test" appears in both channels. If the command says "NOT sent", copy the address again. Afterwards
take the two lines out of `.env`, or your own experiments send alerts too.

## When a message comes

| Problem | Channel | Comes after |
|---|---|---|
| An error in our code | errors | The first time |
| An AI key or the login for emails does not work, a service refuses us | errors | The first time |
| The database takes nothing new | errors | The first time |
| The database does not answer, emails are not sent | errors | 3 times in 10 minutes |
| The database is 80% full, checked after a file is processed successfully | errors | The first time, then once a day |
| The AI is overloaded, or its quota is used up | warnings | 3 times in 10 minutes |
| Another service is slow or down | warnings | 3 times in 10 minutes |

- **The pause starts after Discord accepts the message.** For most problems it lasts an hour.
  If delivery fails, another occurrence can trigger an alert after a short wait. The next message
  says how often the problem happened in between.
- **No news:** wrong passwords, files that cannot be read, a mistyped email address, limits that someone reached,
  and people who close the page.
- **Nothing private:** questions, file text, emails and keys are never sent. That is why a message sometimes names
  only the kind of error.
- **To find the full text:** search the log of Render for the request in the message. Work in the background, such
  as reading a file, has no request: go to the time of the message, and search for the file named in "Where in
  the code" or for the error.
  For emails, the log too has only the kind of error and its code.

## What it cannot tell you

If the API itself is down, it cannot write. For that, let a service such as UptimeRobot open
`/api/v1/health` of your website every few minutes. The counts are in memory, so they start again when Render
restarts the API.

## Change it

Everything is in `backend/app/alerts.py`: `OFTEN` and `WINDOW` for how often a problem has to come back, `HOUR`
for the pause, and `WHAT` for the words. `DATABASE_LIMIT_MB` is the size your plan allows, 500 for the free plan of
Supabase.
