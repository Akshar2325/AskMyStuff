# Accounts

- **Email and password.** Passwords are stored scrambled (Argon2) and need at least 8 characters.
- **Google**, once its keys are set. See [Connect your keys](../guide/connect-keys.md#google-sign-in).
- **Verifying the email.** After sign-up an email brings a 6-digit code and a button. See below.
- **Forgot password** sends a link that works for one hour. Using it signs you out everywhere, and an
  email tells you that the password was changed.
- **Sign-in lasts 30 days** in one cookie that scripts cannot read.
- **Delete account** in Settings removes files, chats, projects and memory at once. People with a
  password must type it. People who use Google only confirm.

The forgot-password page gives the same reply whether or not an email has an account.

## Verifying an email

- The code and the button work once, for 15 minutes. After five wrong codes only a new one helps. A new
  email ends the old one. It can be sent after a minute, five times an hour.
- The code goes on the page where you signed up. The button works on any device. In the browser where
  you signed up it finishes by itself. Elsewhere it asks for one more press, because mail scanners open
  links too, and it signs nobody in there.
- Until then the account can only be verified, given another address, signed out or deleted.
- **Nobody is locked out by the mail setup.** Without a mail server, or if it refuses the email, the
  account works right away and is never asked. So are accounts from before this existed. Google
  accounts count as verified.
- Signing up with someone else's address does not block it. A new sign-up with the same address
  replaces an account that still waits.
- If someone with a verified email later uses "Continue with Google", both ways to sign in work. If the
  email was never verified, the password and all sessions are removed first, because a stranger may have
  made the account.

The rules are in `app/api/email_check.py`, the endpoints in `app/api/verify_email.py`, and the emails in
`app/core/mail.py`. The block on everything else is `get_current` in `app/api/deps.py`.

## The emails

All emails share `app/core/mail_assets/layout.html` and the small parts in `app/core/mail_layout.py`, which
write the HTML and the plain text together. The moving pictures are drawn by a script. After a change:

```bash
uv run python app/core/mail_assets/make_images.py
```

Outlook shows only the first frame of a picture, so each loop starts with the finished one. Never put
words a user typed, such as a name, into an email: anyone can sign up with a stranger's address.
