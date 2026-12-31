# Accounts

- **Email and password.** Passwords are stored scrambled (Argon2) and need at least 8 characters.
- **Google**, once its keys are set. See [Connect your keys](../guide/connect-keys.md#google-sign-in).
- **Verifying the email.** After sign-up an email brings a 6-digit code and a button. See below.
- **Forgot password** sends a link that works for one hour. Using it signs you out everywhere, and an
  email tells you that the password was changed.
- **Sign-in lasts 30 days** in one cookie that scripts cannot read.
- **Two-step login**, in Settings under Security. See below.
- **Delete account** in Settings removes files, chats, projects, shared links and memory at once. People with a
  password must type it. People who use Google only confirm.
- **Download my data** in Settings saves everything as one ZIP: the files as they were uploaded, every
  chat as Markdown, and `data.json` with the account, projects, file summaries, chats, memories and daily
  usage. Never a password, a session or the search index.

**How the ZIP is made:** it is written while it is sent, so the server holds one file at a time and
nothing touches its disk. PDF and DOCX are not compressed again. A file that does not load within 25
seconds is left out, and a note at the top of the ZIP names it. One person can run one download at a
time, and the server runs at most five. So that nobody blocks a place, a download ends when the browser
takes nothing for a minute, or after 3 minutes plus the time its files need at 2 Mbit/s: 17 minutes for the
most someone can have, 200 MB.

The forgot-password page gives the same reply whether or not an email has an account, and also when
the account got its five emails for this hour.

## Verifying an email

- The code and the button work once, for 15 minutes. After five wrong codes only a new one helps. A new
  email ends the old one. It can be sent after a minute, five times an hour.
- The code goes on the page where you signed up. The button works only in a browser that is signed in to
  the account that waits, and there it finishes by itself. Anywhere else it changes nothing and says to
  type the code. **Why:** anyone can sign up with someone else's address. If the owner of the address
  could verify that account by pressing the button, the stranger would keep its password.
- Until then the account can only be verified, given another address, signed out or deleted.
- **Nobody is locked out by the mail setup.** Without a mail server, or if it refuses the email, the
  account works right away and is never asked. So are accounts from before this existed. Google
  accounts count as verified.
- Signing up with someone else's address does not block it. A new sign-up with the same address
  replaces an account that still waits. When too many emails went to an address, a sign-up still works.
  The account then waits without a code, and the page shows when one can be sent.
- If someone with a verified email later uses "Continue with Google", both ways to sign in work. If the
  email was never verified, the password and all sessions are removed first, because a stranger may have
  made the account.

The rules are in `app/api/email_check.py`, the endpoints in `app/api/verify_email.py`, and the emails in
`app/core/mail.py`. The block on everything else is `get_current` in `app/api/deps.py`.

## The emails

Sending has two threads of its own and ten seconds, so a mail server that hangs holds up nothing else.
All emails share `app/core/mail_assets/layout.html` and the small parts in `app/core/mail_layout.py`, which
write the HTML and the plain text together. The moving pictures are drawn by a script. After a change:

```bash
uv run python app/core/mail_assets/make_images.py
```

Outlook shows only the first frame of a picture, so each loop starts with the finished one. Never put
words a user typed, such as a name, into an email: anyone can sign up with a stranger's address.

## Two-step login

It is on as soon as someone has one of these, and off when the last one is removed.

| Method | What happens |
|---|---|
| Passkey | The browser asks for a fingerprint, a face, a screen lock, a security key or a phone nearby. One person can have 20 |
| Authenticator app | Six digits that change every 30 seconds. Offered once `SECRET_KEY` is set |

A passkey also signs in by itself with "Use a passkey", because the device checks the person. After a
password or Google, the page `/sign-in/two-step` asks for the second step. That sign-in ends after ten
minutes or five wrong codes. Twenty wrong app codes in a day stop codes for that account until the next
day, but not passkeys and backup codes.

**Backup codes.** The first method comes with ten. They are shown once, stored scrambled and work once.
Someone who uses one has lost something, so it always leads to a new password:

| Typed | Proven | After the new password |
|---|---|---|
| At the second step | The password (or Google) and the code | Signed in, on the Security section of Settings |
| In the password field | The code only | Not signed in. The second step is asked for as before |

So a sheet of backup codes and the email address together open an account. The page says to keep the
sheet somewhere safe.

**Changing any of it** needs a proof from the last ten minutes: a sign-in, the password, a code or a
passkey. An old session is not enough. A password reset by email never turns two-step login off.

**If `SECRET_KEY` is lost or changed**, codes from apps stop working and nobody is let in without a
second step because of it. Passkeys and backup codes still work. In Settings people then see that their
app no longer works, remove it and set it up again.

When Google takes over an account whose email was never verified, the methods and codes that were on it are removed
with the old password.
