"""Emails about changes to someone's security, each with the button that takes the change back.

A notice is written together with the change. One loop sends what has not gone out yet, so none is
lost when the mail server fails, when many other emails are waiting or when the API restarts.
"""

import asyncio
import contextlib
import datetime as dt
import uuid
from typing import Literal

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.logging import event, log
from app.core.mail import send_security_notice
from app.core.security import hash_token, new_token
from app.db.models import SecurityNotice, User
from app.db.session import SessionLocal

# How long the button works, from the moment the email goes out.
TAKE_BACK = dt.timedelta(days=3)
# The waits between tries. They reach over a day, because a mail account that has sent all it may in
# a day refuses everything until the next. After the last one the address gets no more tries.
PAUSES = [dt.timedelta(minutes=wait) for wait in (1, 5, 15, 60, 180, 360, 720, 1440)]
IDLE_SECONDS = 60

Change = Literal[
    "app_added",
    "app_removed",
    "passkey_added",
    "passkey_removed",
    "backup_codes_made",
    "backup_code_used",
    "turned_off",
    "password_changed",
    "app_connected",
    "key_made",
]
NOTICES: dict[Change, tuple[str, str]] = {
    "app_added": (
        "An authenticator app was added",
        "Codes from an authenticator app now work as the second step when you sign in.",
    ),
    "app_removed": (
        "Your authenticator app was removed",
        "Codes from your authenticator app no longer work for signing in.",
    ),
    "passkey_added": ("A passkey was added", "A new passkey can now sign in to your account."),
    "passkey_removed": (
        "A passkey was removed",
        "One of your passkeys no longer works for signing in.",
    ),
    "backup_codes_made": (
        "New backup codes were made",
        "Your new backup codes work from now on, and the old ones have stopped working.",
    ),
    "backup_code_used": (
        "A backup code was used",
        "Someone used one of your backup codes to get into your account or to change its password.",
    ),
    "turned_off": (
        "Two-step login was turned off",
        "Your account can now be opened with just your password or Google.",
    ),
    "password_changed": (
        "Your password was changed",
        "A new password was chosen for your account.",
    ),
    "app_connected": (
        "An app was connected",
        "An app can now read what you allowed it to read. Settings shows all connected apps.",
    ),
    "key_made": (
        "A key was made",
        "Whoever has this new key can read your files. Settings shows all keys.",
    ),
}

_wake = asyncio.Event()
_handing_over: set[asyncio.Task] = set()


def wake() -> None:
    _wake.set()


def write(db: AsyncSession, user: User, change: Change) -> None:
    """In the transaction of the change itself, so there is never one without the other. A server
    that sends no email keeps none."""
    if get_settings().sends_email:
        expires = dt.datetime.now(dt.UTC) + TAKE_BACK
        db.add(SecurityNotice(user_id=user.id, change=change, expires_at=expires))


async def older_changes(db: AsyncSession, user_id: uuid.UUID) -> int:
    """After a press, the notices that are left are about changes from before it."""
    count = select(func.count()).select_from(SecurityNotice)
    mine = count.where(SecurityNotice.user_id == user_id, SecurityNotice.expires_at > func.now())
    return await db.scalar(mine) or 0


async def send_forever() -> None:
    while True:
        _wake.clear()
        try:
            if await send_one():
                continue
        except Exception:
            log.exception("notice loop error")
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(_wake.wait(), IDLE_SECONDS)


async def send_one() -> bool:
    """Tries the next notice that is due. False when there is none."""
    if not get_settings().sends_email:
        return False
    async with SessionLocal() as db:
        await db.execute(delete(SecurityNotice).where(SecurityNotice.expires_at < func.now()))
        found = await db.execute(
            select(SecurityNotice, User.email)
            .join(User, User.id == SecurityNotice.user_id)
            .where(
                SecurityNotice.sent_at.is_(None),
                SecurityNotice.tries <= len(PAUSES),
                SecurityNotice.next_try_at <= func.now(),
            )
            .order_by(SecurityNotice.next_try_at)
            .limit(1)
            .with_for_update(of=SecurityNotice, skip_locked=True)
        )
        if not (row := found.first()):
            await db.commit()
            return False
        notice, email = row
        # Only the hash is stored, so each try has a new token. It is saved before the email goes
        # out: the button must work when it arrives, and a crash in between leads to another try.
        token, now = new_token(), dt.datetime.now(dt.UTC)
        notice.token_hash = hash_token(token)
        notice.expires_at = now + TAKE_BACK
        notice.next_try_at = now + PAUSES[min(notice.tries, len(PAUSES) - 1)]
        notice.tries += 1
        await db.commit()
    # A task of its own, so a restart waits for its end instead of forgetting that it was sent.
    task = asyncio.create_task(_hand_over(notice, email, token))
    _handing_over.add(task)
    task.add_done_callback(_handing_over.discard)
    await asyncio.shield(task)
    return True


async def _hand_over(notice: SecurityNotice, email: str, token: str) -> None:
    link = f"{get_settings().web_url}/not-me?token={token}"
    if await send_security_notice(email, *NOTICES[notice.change], link):
        async with SessionLocal() as db:
            await db.execute(
                update(SecurityNotice)
                .where(SecurityNotice.id == notice.id)
                .values(sent_at=func.now())
            )
            await db.commit()
    elif notice.tries > len(PAUSES):
        event("security notice given up", change=notice.change)


async def finished() -> None:
    """For a shutdown, after `send_forever` was cancelled."""
    await asyncio.gather(*set(_handing_over), return_exceptions=True)
