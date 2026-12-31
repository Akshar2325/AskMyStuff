"""Does this address belong to the person who signed up? The rules, without the endpoints.

An account waits for its check only while `users.email_check_due` is true, and it has one row in
`email_checks` during that time. It is set only if an email can be sent, and taken back if the mail
server refuses it, so a broken mail setup keeps nobody out.

Every change locks the user's row first. So a code for an old address can never verify a new one,
and many tries at once are counted one by one.
"""

import datetime as dt
import secrets
import uuid

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.mail import send_verification
from app.core.ratelimit import check_rate
from app.core.security import hash_password, hash_token, new_token
from app.db.models import EmailCheck, User

VALID = dt.timedelta(minutes=15)
RESEND_AFTER = dt.timedelta(seconds=60)
MAX_WRONG_TRIES = 5
EMAILS_PER_HOUR = 5


def limit_emails(user: User, ip: str) -> None:
    """So nobody can fill a stranger's inbox or guess code after code. One address allows twice as
    many from all visitors together, so one of them cannot keep its owner from signing up."""
    check_rate(f"verify:{user.id}", EMAILS_PER_HOUR, seconds=3600)
    check_rate(f"verify:{user.email}:{ip}", EMAILS_PER_HOUR, seconds=3600)
    check_rate(f"verify:{user.email}", 2 * EMAILS_PER_HOUR, seconds=3600)


async def lock_user(db: AsyncSession, user_id: uuid.UUID) -> User | None:
    return await db.get(User, user_id, with_for_update=True, populate_existing=True)


async def free_address(db: AsyncSession, email: str) -> None:
    """Remove an account that never proved this address, so it cannot keep the owner out. It has no
    files: the API refuses everything while an account waits."""
    await db.execute(delete(User).where(User.email == email, User.email_check_due))


async def confirm_address(db: AsyncSession, user: User) -> None:
    """The person has shown that the address is theirs, with a code, a link or Google."""
    user.email_verified_at = user.email_verified_at or dt.datetime.now(dt.UTC)
    user.email_check_due = False
    await db.execute(delete(EmailCheck).where(EmailCheck.user_id == user.id))


async def send_check(db: AsyncSession, user: User) -> None:
    """Email a new code and link, which end the old ones. Commits. If the mail server does not take
    the email, the person is not asked."""
    code, token = f"{secrets.randbelow(10**6):06}", new_token()
    await db.merge(
        EmailCheck(
            user_id=user.id,
            # There are only a million codes, so a fast hash could be tried backwards in a moment.
            code_hash=hash_password(code),
            token_hash=hash_token(token),
            wrong_tries=0,
            sent_at=dt.datetime.now(dt.UTC),
        )
    )
    user.email_check_due = True
    # Before the email goes out, which can take seconds: no lock is held while we wait for it.
    await db.commit()
    link = f"{get_settings().web_url}/verify-email?token={token}"
    if await send_verification(user.email, code, link):
        return
    locked = await lock_user(db, user.id)
    check = await db.get(EmailCheck, user.id, populate_existing=True)
    # Unless the account is gone, or a newer email is on its way by now.
    if locked and check and check.token_hash == hash_token(token):
        locked.email_check_due = False
        await db.delete(check)
    await db.commit()
