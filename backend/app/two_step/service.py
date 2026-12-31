"""Two-step login in the database: what someone has set up, and the steps they are in the middle of.

Every change to someone's security ends in `save`, which also tells them about it by email.
"""

import asyncio
import datetime as dt
import uuid
from dataclasses import dataclass
from typing import Literal

from sqlalchemy import Select, case, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.logging import event
from app.core.mail import send_security_notice
from app.core.ratelimit import check_rate
from app.core.security import hash_password, hash_token, new_token
from app.db.models import (
    AuthChallenge,
    AuthenticatorApp,
    AuthSession,
    BackupCode,
    Passkey,
    PasswordReset,
    SecurityNotice,
    User,
)
from app.two_step import codes

LIFE = dt.timedelta(minutes=10)
MAX_TRIES = 5
WRONG_CODES_PER_DAY = 20
DAY = dt.timedelta(days=1)
MAX_PASSKEYS = 20
# Each of them sends an email. Without a limit someone could bury the one that matters, or use up
# what the mail server allows for everybody. Removing is always allowed: it may be the owner, who
# throws someone out.
ADDITIONS_PER_HOUR = 30
# How long the button in such an email works.
TAKE_BACK = dt.timedelta(days=7)

# What a challenge was made for. It is good for nothing else.
Purpose = Literal["second-step", "use-passkey", "prove", "add-passkey"]
Change = Literal[
    "app_added",
    "app_removed",
    "passkey_added",
    "passkey_removed",
    "backup_codes_made",
    "backup_code_used",
    "turned_off",
    "password_changed",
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
}
_sending: set[asyncio.Task] = set()


async def save(db: AsyncSession, user: User, change: Change) -> None:
    """Commits a change together with the button that takes it back, then sends the email. It goes
    out while the answer is on its way: a slow mail server must not hold up a sign-in."""
    token = new_token()
    if get_settings().sends_email:
        now = dt.datetime.now(dt.UTC)
        await db.execute(
            delete(SecurityNotice).where(
                SecurityNotice.user_id == user.id, SecurityNotice.expires_at < now
            )
        )
        db.add(
            SecurityNotice(
                token_hash=hash_token(token), user_id=user.id, expires_at=now + TAKE_BACK
            )
        )
    await db.commit()
    event("security changed", change=change)
    link = f"{get_settings().web_url}/not-me?token={token}"
    task = asyncio.create_task(send_security_notice(user.email, *NOTICES[change], link))
    _sending.add(task)
    task.add_done_callback(_sending.discard)


async def take_back(db: AsyncSession, token: str) -> User | None:
    """The owner says that a change was not theirs. Whoever made it is thrown out: everything that
    was added for signing in since then, all backup codes, sessions and begun steps, and the
    password. Older methods stay, because all this proves is that someone reads the mailbox.
    Does not commit."""
    valid = (
        SecurityNotice.token_hash == hash_token(token),
        SecurityNotice.expires_at > dt.datetime.now(dt.UTC),
    )
    owner = select(SecurityNotice.user_id).where(*valid).scalar_subquery()
    user = await db.scalar(select(User).where(User.id == owner).with_for_update())
    since = await db.scalar(
        delete(SecurityNotice).where(*valid).returning(SecurityNotice.changed_at)
    )
    if user is None or since is None:
        return None
    for method in (AuthenticatorApp, Passkey):
        await db.execute(
            delete(method).where(method.user_id == user.id, method.created_at >= since)
        )
    for table in (BackupCode, AuthChallenge, AuthSession, PasswordReset):
        await db.execute(delete(table).where(table.user_id == user.id))
    # Later emails are about changes that are gone now.
    await db.execute(
        delete(SecurityNotice).where(
            SecurityNotice.user_id == user.id, SecurityNotice.changed_at >= since
        )
    )
    # At once and not with the new password: until then the old one would still let the other in.
    if user.password_hash:
        user.password_hash = hash_password(new_token())
    event("security change taken back")
    return user


async def notices_sent() -> None:
    await asyncio.gather(*set(_sending), return_exceptions=True)


# --- what is set up ---


@dataclass
class Methods:
    app: AuthenticatorApp | None
    passkeys: list[Passkey]

    @property
    def on(self) -> bool:
        """Also on while SECRET_KEY is missing: a lost key must not open anyone's account."""
        return self.app is not None or bool(self.passkeys)

    @property
    def app_works(self) -> bool:
        return self.app is not None and codes.decrypt(self.app.secret) is not None

    def choices(self) -> dict:
        """What the second step can ask for. A backup code always works, so it is not listed."""
        return {"passkey": bool(self.passkeys), "app": self.app_works}


async def methods_of(db: AsyncSession, user_id: uuid.UUID) -> Methods:
    passkeys = select(Passkey).where(Passkey.user_id == user_id).order_by(Passkey.created_at)
    app = select(AuthenticatorApp).where(AuthenticatorApp.user_id == user_id)
    return Methods(await db.scalar(app), list(await db.scalars(passkeys)))


async def backup_codes_left(db: AsyncSession, user_id: uuid.UUID) -> int:
    count = select(func.count()).select_from(BackupCode).where(BackupCode.user_id == user_id)
    return await db.scalar(count) or 0


# --- steps that were begun ---


async def begin(
    db: AsyncSession, purpose: Purpose, token: str, user_id: uuid.UUID | None = None
) -> None:
    now = dt.datetime.now(dt.UTC)
    # Clears what others left behind. Rows that another request is clearing already are skipped.
    old = select(AuthChallenge.token_hash).where(AuthChallenge.expires_at < now)
    await db.execute(
        delete(AuthChallenge).where(
            AuthChallenge.token_hash.in_(old.with_for_update(skip_locked=True))
        )
    )
    db.add(
        AuthChallenge(
            token_hash=hash_token(token), purpose=purpose, user_id=user_id, expires_at=now + LIFE
        )
    )
    await db.commit()


def _open(purpose: Purpose, token: str) -> tuple:
    return (
        AuthChallenge.token_hash == hash_token(token),
        AuthChallenge.purpose == purpose,
        AuthChallenge.expires_at > dt.datetime.now(dt.UTC),
    )


async def finish(db: AsyncSession, purpose: Purpose, token: str) -> AuthChallenge | None:
    """Takes the challenge out, so it works once, even for two requests at the same moment."""
    taken = await db.scalar(
        delete(AuthChallenge).where(*_open(purpose, token)).returning(AuthChallenge)
    )
    await db.commit()
    return taken


async def second_step_of(db: AsyncSession, token: str) -> User | None:
    """Who is being asked for a second step."""
    begun = select(User).join(AuthChallenge, AuthChallenge.user_id == User.id)
    return await db.scalar(begun.where(*_open("second-step", token)))


async def count_try(db: AsyncSession, token: str) -> int | None:
    """Counts first and checks after, so many guesses at once cannot pass the limit.

    The number of tries left after this one, or None if there was none left.
    """
    tries = await db.scalar(
        update(AuthChallenge)
        .where(*_open("second-step", token), AuthChallenge.tries < MAX_TRIES)
        .values(tries=AuthChallenge.tries + 1)
        .returning(AuthChallenge.tries)
    )
    await db.commit()
    return None if tries is None else MAX_TRIES - tries


# --- checking codes ---


async def check_app_code(db: AsyncSession, user_id: uuid.UUID, code: str) -> bool:
    """Six digits can be guessed by someone patient, so wrong ones are also counted for the account.
    Counts first and checks after, like `count_try`."""
    app = AuthenticatorApp
    now = dt.datetime.now(dt.UTC)
    today = app.wrong_since > now - DAY
    counted = await db.execute(
        update(app)
        .where(app.user_id == user_id)
        .where(or_(app.wrong_since.is_(None), ~today, app.wrong_codes < WRONG_CODES_PER_DAY))
        .values(
            wrong_codes=case((today, app.wrong_codes + 1), else_=1),
            wrong_since=case((today, app.wrong_since), else_=now),
        )
        .returning(app.secret, app.last_step)
    )
    row = counted.first()
    await db.commit()
    if row is None:
        if await db.scalar(select(app.user_id).where(app.user_id == user_id)) is None:
            return False
        raise AppError(
            429,
            "wrong_codes_today",
            "Too many wrong codes today. Use a passkey or a backup code, or try tomorrow.",
        )
    secret = codes.decrypt(row.secret)
    step = codes.matching_step(secret, code, after=row.last_step) if secret else None
    if step is None:
        return False
    # The condition is checked again while writing: the same code may arrive twice at once.
    accepted = await db.scalar(
        update(AuthenticatorApp)
        .where(AuthenticatorApp.user_id == user_id, AuthenticatorApp.last_step < step)
        .values(last_step=step, wrong_codes=0)
        .returning(AuthenticatorApp.last_step)
    )
    await db.commit()
    return accepted is not None


async def spend_backup_code(
    db: AsyncSession, user: User | None, text: str, keep_last: bool = False
) -> bool:
    """Does the same work for an unknown person, so the time it takes tells nothing."""
    code = codes.as_backup_code(text)
    if code is None:
        return False
    user_id = user.id if user else uuid.uuid4()
    code_hash = await asyncio.to_thread(codes.hash_backup_code, user_id, code)
    # One at a time, so a code works once, and two of them at once cannot leave none.
    await db.execute(_locked(user_id))
    unused = set(
        await db.scalars(select(BackupCode.code_hash).where(BackupCode.user_id == user_id))
    )
    if user is None or code_hash not in unused:
        return False
    if keep_last and len(unused) == 1:
        raise AppError(
            409,
            "last_backup_code",
            "This is your last backup code, so keep it. Reset your password by email, then sign in "
            "and use this code as the second step.",
        )
    await db.execute(
        delete(BackupCode).where(BackupCode.user_id == user_id, BackupCode.code_hash == code_hash)
    )
    await save(db, user, "backup_code_used")
    return True


# --- changes in Settings ---


def _locked(user_id: uuid.UUID) -> Select:
    return select(User.id).where(User.id == user_id).with_for_update(key_share=True)


async def _lock(db: AsyncSession, user_id: uuid.UUID) -> Methods:
    """One change at a time for each person, so "first" and "last" method are never wrong."""
    await db.execute(_locked(user_id))
    return await methods_of(db, user_id)


async def _lock_to_add(db: AsyncSession, user_id: uuid.UUID) -> Methods:
    check_rate(f"security:{user_id}", ADDITIONS_PER_HOUR, seconds=3600)
    return await _lock(db, user_id)


async def _write_backup_codes(db: AsyncSession, user_id: uuid.UUID) -> list[str]:
    fresh = [codes.new_backup_code() for _ in range(codes.BACKUP_CODES)]

    def hashes() -> list[str]:
        plain = (codes.as_backup_code(code) or "" for code in fresh)
        return [codes.hash_backup_code(user_id, code) for code in plain]

    await db.execute(delete(BackupCode).where(BackupCode.user_id == user_id))
    for code_hash in await asyncio.to_thread(hashes):
        db.add(BackupCode(user_id=user_id, code_hash=code_hash))
    return fresh


async def add_app(db: AsyncSession, user: User, secret: str, step: int) -> list[str] | None:
    """Backup codes come back only with the first method. Nobody can read them again later."""
    before = await _lock_to_add(db, user.id)
    values = {
        "secret": codes.encrypt(secret),
        "last_step": step,
        "wrong_codes": 0,
        "created_at": func.now(),
    }
    await db.execute(
        insert(AuthenticatorApp)
        .values(user_id=user.id, **values)
        .on_conflict_do_update(index_elements=[AuthenticatorApp.user_id], set_=values)
    )
    fresh = None if before.on else await _write_backup_codes(db, user.id)
    await save(db, user, "app_added")
    return fresh


async def add_passkey(db: AsyncSession, user: User, passkey: Passkey) -> list[str] | None:
    before = await _lock_to_add(db, user.id)
    if len(before.passkeys) >= MAX_PASSKEYS:
        raise AppError(409, "too_many_passkeys", "Remove a passkey you no longer use first.")
    db.add(passkey)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise AppError(409, "known_passkey", "This passkey is already in use.") from None
    fresh = None if before.on else await _write_backup_codes(db, user.id)
    await save(db, user, "passkey_added")
    return fresh


async def new_backup_codes(db: AsyncSession, user: User) -> list[str]:
    if not (await _lock_to_add(db, user.id)).on:
        raise AppError(409, "two_step_off", "Turn on two-step login first.")
    fresh = await _write_backup_codes(db, user.id)
    await save(db, user, "backup_codes_made")
    return fresh


async def _save_removal(db: AsyncSession, user: User, change: Change) -> None:
    """Without a method two-step login is off, and then backup codes must not work either."""
    if not (await methods_of(db, user.id)).on:
        await db.execute(delete(BackupCode).where(BackupCode.user_id == user.id))
    await save(db, user, change)


async def remove_app(db: AsyncSession, user: User) -> None:
    if (await _lock(db, user.id)).app is None:
        return
    await db.execute(delete(AuthenticatorApp).where(AuthenticatorApp.user_id == user.id))
    await _save_removal(db, user, "app_removed")


async def remove_passkey(db: AsyncSession, user: User, passkey_id: uuid.UUID) -> None:
    await _lock(db, user.id)
    await db.execute(delete(Passkey).where(Passkey.user_id == user.id, Passkey.id == passkey_id))
    await _save_removal(db, user, "passkey_removed")


async def turn_off(db: AsyncSession, user: User) -> None:
    if not (await _lock(db, user.id)).on:
        return
    await forget_methods(db, user.id)
    await save(db, user, "turned_off")


async def forget_methods(db: AsyncSession, user_id: uuid.UUID) -> None:
    """Removes every method, every backup code and everything begun with them. Does not commit."""
    for table in (AuthenticatorApp, Passkey, BackupCode, AuthChallenge):
        await db.execute(delete(table).where(table.user_id == user_id))


async def password_changed(db: AsyncSession, user_id: uuid.UUID) -> None:
    """A second step begun with the old password ends here. Two-step login itself stays on."""
    await db.execute(delete(AuthChallenge).where(AuthChallenge.user_id == user_id))
    await db.execute(
        update(AuthenticatorApp).where(AuthenticatorApp.user_id == user_id).values(wrong_codes=0)
    )
