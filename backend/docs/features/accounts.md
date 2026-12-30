# Accounts

- **Email and password.** Passwords are stored scrambled (Argon2) and need at least 8 characters.
- **Google**, once its keys are set. See [Connect your keys](../guide/connect-keys.md#google-sign-in).
- **Forgot password** sends a link that works for one hour. Using it signs you out everywhere.
- **Sign-in lasts 30 days** in one cookie that scripts cannot read.
- **Delete account** in Settings removes files, chats, projects and memory at once. People with a
  password must type it. People who use Google only confirm.

Sign-up does not check that you own the email address. The forgot-password page gives the same reply
whether or not an email has an account.
