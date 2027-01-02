# Accounts

- **Email and password.** Passwords are stored scrambled (Argon2) and need at least 8 characters.
- **Google**, once its keys are set. See [Connect your keys](../guide/connect-keys.md#google-sign-in).
- **Verifying the email.** After sign-up an email brings a 6-digit code and a button. See below.
- **Forgot password** sends a link that works for one hour. Using it signs you out everywhere and disconnects
  all apps and keys, and an email tells you that the password was changed.
- **Sign-in lasts 30 days** in one cookie that scripts cannot read.
- **Two-step login**, in Settings under Security. See below.
- **Delete account** in Settings removes files, chats, projects, shared links and memory at once. People with a
  password must type it. People who use Google only confirm.
- **Download my data** in Settings saves everything as one ZIP: the files as they were uploaded, every
  chat as Markdown, and `data.json` with the account, projects, file summaries, chats, memory and daily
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
  replaces an account that still waits. When too many emails went to an address, or too many others are
  being sent at that moment, a sign-up still works. The account then waits without a code, and the page
  shows when one can be sent. Only a mail server that fails lets someone in unchecked, not a long line.
- **Known limit:** each sign-up with an address deletes the account that waits with it. So a stranger who
  keeps signing up with someone's address can keep replacing the owner's account: the code the owner is
  about to type belongs to an account that is gone, and the page leads to the sign-in. After 20 emails in an
  hour no new code goes there either. Nothing is lost, because a waiting account has no files, and the
  stranger never gets in. The way out is "Continue with Google", which proves the address at once, or
  signing up again when the stranger has stopped. A real fix would let several accounts wait with one
  address and keep the first that is verified.
- If someone with a verified email later uses "Continue with Google", both ways to sign in work. If the
  email was never verified, the password and all sessions are removed first, because a stranger may have
  made the account.

The rules are in `app/api/email_check.py`, the endpoints in `app/api/verify_email.py`, and the emails in
`app/core/mail.py`. The block on everything else is `get_current` in `app/api/deps.py`.

## The emails

Emails stand in three lines with threads of their own, so a mail server that hangs holds up nothing else,
and nobody can hold up an important email by filling another line:

| Line | Waits | If it fails |
|---|---|---|
| Codes, while a page waits | Ten seconds for its turn, ten for the server | Not tried again. The page can send a new one |
| Reset links | As long as it takes | Four more tries within a quarter of an hour. A restart ends them |
| Notices about changes | As long as it takes | Eight more tries within two days, also after a restart |

A notice is a row in `security_notices`, written together with the change. The loop in
`app/two_step/notices.py` sends what has no `sent_at` yet, when the API starts and from then on. Only the
hash of a button is stored, so each try has a new one. A server without mail settings writes no rows.

All emails share `app/core/mail_assets/layout.html` and the small parts in `app/core/mail_layout.py`, which
write the HTML and the plain text together.

The pictures are on the website, in `frontend/public/email/`, and the emails link to them through `WEB_URL`.
As parts of an email, Gmail listed them as attachments called "noname". Everyone gets the same addresses, so they
do not tell who has read an email. Keep the names: emails that were sent long ago still use them. In emails from your
own computer the pictures are missing, because nobody else can open `localhost`. A script draws them. After a change:

```bash
uv run python app/core/mail_assets/make_images.py
```

On a screen up to 480 pixels wide, the email uses the full width and its button is red-brown, because Gmail
on phones leaves a dark button dark on its dark page. Gmail also has margins of its own, so ours are smaller
there.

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
day, but not passkeys and backup codes. A restart does not clear that count.

**A checked address first.** Accounts from before addresses were checked have never proven theirs. When
such an account adds its first method, a window sends a code to the address and goes on once it is typed.
Nothing else is blocked meanwhile. Otherwise a stranger who once signed up with the address could shut its
owner out, and "Continue with Google" would take the methods away. Without a mail server nobody is asked.
If the mail server fails, the window says so, and two-step login has to wait.

**Backup codes.** The first method comes with ten. They are shown once, stored scrambled and work once.
Someone who uses one has lost something, so it always leads to a new password:

| Typed | Proven | After the new password |
|---|---|---|
| At the second step | The password (or Google) and the code | Signed in, on the Security section of Settings |
| In the password field | The code only | Not signed in. The second step is asked for as before |

So a sheet of backup codes and the email address together open an account. The page says to keep the
sheet somewhere safe.

The **last** backup code does nothing in the password field. It would be missing at the second step
afterwards, and its owner would be locked out. The page says to reset the password by email and to keep the
code for the second step.

**Changing any of it** needs a proof from the last ten minutes: a sign-in, the password, a code or a
passkey. An old session is not enough. Ten wrong passwords in an hour stop that session from trying, and
wrong passwords at the sign-in page do not count here. A password reset by email never turns two-step
login off. One account can add methods and make new codes 30 times an hour, because each sends an email.
Removing is not limited.

**If `SECRET_KEY` is lost or changed**, codes from apps stop working and nobody is let in without a
second step because of it. Passkeys and backup codes still work. In Settings people then see that their
app no longer works, remove it and set it up again.

When Google takes over an account whose email was never verified, the methods and codes that were on it
are removed with the old password. With a mail server such an account has none.

## "This wasn't me"

Every change to two-step login, a used backup code, a new password, a connected app and a new key send an email with this button. It
works once, for 3 days after the email went out. The page behind it asks for one more press, because mail
scanners open links. Then

- every passkey and app that was added at the time of that change or later is removed,
- all backup codes, sessions, reset links, begun sign-ins, connected apps and keys end, and the old password
  stops working at once,
- the person chooses a new password, and signs in with it.

Methods from before the change stay. The button only proves that someone reads the mailbox, and that must
not be enough to remove a second step that was there before. So with several emails about changes that were
not yours, the oldest one undoes the most. The emails say so, and after a press the page says how many older
changes still have a working button.

**What this costs:** in the first three days a new method does not protect from someone who reads the
mailbox. They can press the button in the email about it, choose a password and get in, unless an older
method is there. Three days are a compromise: long enough to notice a thief, short enough for that gap.

The links are in their own table, `security_notices`. A thief can empty `password_resets` by changing the
password, but not this one. The rules are `take_back` in `app/two_step/service.py`.

## Helping someone who lost everything

Someone without their devices, backup codes and a "This wasn't me" email cannot get past the second step,
and there is no page for it on purpose. Whoever runs the site can turn it off in the database.

1. **Make sure it is the owner.** Write to the address of the account and wait for the answer from there: a
   sender can be faked. Someone else may read that mailbox, which is what two-step login is for, so also ask
   for something only the owner knows, such as the names of their files. After this step one email is enough
   to open the account.
2. Remove the methods, the backup codes and the sessions, all at once:

   ```sql
   BEGIN;
   DELETE FROM authenticator_apps WHERE user_id = (SELECT id FROM users WHERE email = 'ann@example.com');
   DELETE FROM passkeys WHERE user_id = (SELECT id FROM users WHERE email = 'ann@example.com');
   DELETE FROM backup_codes WHERE user_id = (SELECT id FROM users WHERE email = 'ann@example.com');
   DELETE FROM auth_challenges WHERE user_id = (SELECT id FROM users WHERE email = 'ann@example.com');
   DELETE FROM auth_sessions WHERE user_id = (SELECT id FROM users WHERE email = 'ann@example.com');
   COMMIT;
   ```

   Addresses are stored in small letters. Two-step login is on as long as one row is left in the first two
   tables.
3. Tell them to use "Forgot it?" for a new password, and to set two-step login up again.
