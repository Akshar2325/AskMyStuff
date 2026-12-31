"""Does this address belong to the person who signed up? The rules, without the endpoints.

An account waits for its check only while `users.email_check_due` is true. It is set only if an
email can be sent, and taken back if the mail server refuses it, so a broken mail setup keeps nobody
out. `email_checks` holds the one code that is valid now. An account can also wait without a code:
see `start_check`.

Every change locks the user's row first. So a code for an old address can never verify a new one,
and many tries at once are counted one by one.
"""

import datetime as dt
import secrets
import uuid

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.mail import MailBusy, send_address_code, send_verification
from app.core.ratelimit import check_rates, seconds_left, uncount
from app.core.security import hash_password, hash_token, new_token
from app.db.models import EmailCheck, User

VALID = dt.timedelta(minutes=15)
RESEND_AFTER = dt.timedelta(seconds=60)
MAX_WRONG_TRIES = 5
HOUR = 3600
EMAILS_PER_HOUR = 5
EMAILS_PER_HOUR_FROM_ALL = 20  # to one address, from all visitors together


def _limits(user: User, ip: str) -> list[tuple[str, int]]:
    return [
        (f"verify:{user.id}", EMAILS_PER_HOUR),
        (f"verify:{user.email}:{ip}", EMAILS_PER_HOUR),
        (f"verify:{user.email}", EMAILS_PER_HOUR_FROM_ALL),
    ]


def next_email_in(user: User, ip: str) -> int:
    """Seconds until the limits allow another email. 0 is now."""
    return max(seconds_left(key, limit, HOUR) for key, limit in _limits(user, ip))


def limit_emails(user: User, ip: str) -> None:
    """So nobody can fill a stranger's inbox or guess code after code."""
    check_rates(_limits(user, ip), HOUR)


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


async def start_check(db: AsyncSession, user: User, ip: str) -> None:
    """For a new account or a new address. Commits. When too many emails went there, or too many
    others are being sent, the account waits without a code. A refusal would let a stranger use up
    the limit and so keep the owner of the address out, and skipping the check would let everyone
    around it."""
    if next_email_in(user, ip):
        # A code for the address before this one must not verify it.
        await db.execute(delete(EmailCheck).where(EmailCheck.user_id == user.id))
        await db.commit()
        return
    await send_check(db, user, ip)


async def send_check(db: AsyncSession, user: User, ip: str, waits: bool = True) -> bool:
    """Email a new code and link, which end the old ones. Commits. If the mail server does not take
    the email, the person is not asked. If the email never got its turn, that says nothing about the
    server: the account goes on waiting, without a code. With `waits` false the account stays open
    meanwhile, and the email has only the code."""
    limit_emails(user, ip)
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
    user.email_check_due = waits
    # Before the email goes out, which can take seconds: no lock is held while we wait for it.
    await db.commit()
    link = f"{get_settings().web_url}/verify-email?token={token}"
    busy = False
    try:
        if waits and await send_verification(user.email, code, link):
            return True
        if not waits and await send_address_code(user.email, code):
            return True
    except MailBusy:
        busy = True
        for key, _ in _limits(user, ip):
            uncount(key)
    locked = await lock_user(db, user.id)
    check = await db.get(EmailCheck, user.id, populate_existing=True)
    # Unless the account is gone, or a newer email is on its way by now.
    if locked and check and check.token_hash == hash_token(token):
        locked.email_check_due = waits and busy
        await db.delete(check)
    await db.commit()
    return False
