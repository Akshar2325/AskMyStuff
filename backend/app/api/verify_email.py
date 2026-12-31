"""The endpoints an account uses while it waits for its email check."""

import datetime as dt
from typing import Annotated

from fastapi import APIRouter, Request
from pydantic import BaseModel, StringConstraints
from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError

from app.api.auth import Email, email_taken, limit_auth
from app.api.deps import Current, CurrentUser, Db, SignedIn, client_ip
from app.api.email_check import (
    MAX_WRONG_TRIES,
    RESEND_AFTER,
    VALID,
    confirm_address,
    free_address,
    limit_emails,
    lock_user,
    next_email_in,
    send_check,
    start_check,
)
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import hash_token, verify_password
from app.db.models import EmailCheck, PasswordReset, User

router = APIRouter(prefix="/auth/verify-email", tags=["auth"])


class Code(BaseModel):
    code: Annotated[str, StringConstraints(pattern=r"^\d{6}$")]


class Token(BaseModel):
    token: str


class NewAddress(BaseModel):
    email: Email


def _expired(check: EmailCheck) -> bool:
    return dt.datetime.now(dt.UTC) > check.sent_at + VALID


async def _state(db: Db, user: User, ip: str) -> dict:
    """What the page shows: does the account still wait, and when can it ask for the next email?"""
    check = await db.get(EmailCheck, user.id, populate_existing=True)
    wait = check.sent_at + RESEND_AFTER - dt.datetime.now(dt.UTC) if check else dt.timedelta()
    return {
        "due": user.email_check_due,
        "email": user.email,
        "resend_in": max(0, round(wait.total_seconds()), next_email_in(user, ip)),
        "sent": check is not None,
        "expired": check is None or _expired(check) or check.wrong_tries >= MAX_WRONG_TRIES,
    }


@router.get("")
async def state(current: SignedIn, request: Request, db: Db) -> dict:
    return await _state(db, current.user, client_ip(request))


@router.post("", status_code=204)
async def verify_code(body: Code, current: SignedIn, request: Request, db: Db) -> None:
    limit_auth(request)
    user = await lock_user(db, current.user.id)
    if not user or (user.email_verified_at and not user.email_check_due):
        return  # done already, on this device or another
    check = await db.get(EmailCheck, user.id)
    if not check or _expired(check):
        raise AppError(
            400, "code_expired", "This code has expired. Send a new one.", values={"reason": "time"}
        )
    if check.wrong_tries >= MAX_WRONG_TRIES:
        raise AppError(
            400, "code_expired", "Too many wrong codes. Send a new one.", values={"reason": "tries"}
        )
    if not verify_password(body.code, check.code_hash):
        check.wrong_tries += 1
        await db.commit()
        raise AppError(400, "wrong_code", "That code is not right. Check the newest email.")
    await confirm_address(db, user)
    await db.commit()


@router.post("/link", status_code=204)
async def verify_link(body: Token, current: SignedIn, request: Request, db: Db) -> None:
    """The button in the email. It verifies only the account that is signed in where it is pressed.
    Anyone can sign up with someone else's address, and the owner of the address may well press the
    button: that must not open the stranger's account."""
    limit_auth(request)
    user = await lock_user(db, current.user.id)
    if not user or not user.email_check_due:
        return  # done already, for example with the code
    check = await db.get(EmailCheck, user.id)
    if not check or check.token_hash != hash_token(body.token) or _expired(check):
        message = "This link does not work anymore."
        raise AppError(400, "bad_link", message, values={"kind": "verify"})
    await confirm_address(db, user)
    await db.commit()


async def _waiting(db: Db, current: Current) -> User:
    user = await lock_user(db, current.user.id)
    if not user or not user.email_check_due:
        raise AppError(409, "already_verified", "Your email is already verified.")
    return user


async def _again(db: Db, user: User, ip: str) -> dict:
    check = await db.get(EmailCheck, user.id)
    now = dt.datetime.now(dt.UTC)
    if check and now < check.sent_at + RESEND_AFTER:
        wait = round((check.sent_at + RESEND_AFTER - now).total_seconds()) or 1
        raise AppError(
            429,
            "email_on_its_way",
            f"An email is on its way. You can send another one in {wait} seconds.",
            {"Retry-After": str(wait)},
            {"seconds": wait},
        )
    limit_emails(user, ip)
    waits = user.email_check_due
    if not await send_check(db, user, waits) and not waits:
        raise AppError(503, "email_not_sent", "The email could not be sent. Try again later.")
    return await _state(db, user, ip)


@router.post("/start")
async def start(current: CurrentUser, request: Request, db: Db) -> dict:
    """For an account that is open but whose address nobody ever checked. Setting up two-step login
    asks for it, see `security.py`. Nothing else is blocked meanwhile."""
    limit_auth(request)
    user = await lock_user(db, current.user.id)
    if not user or user.email_verified_at:
        raise AppError(409, "already_verified", "Your email is already verified.")
    return await _again(db, user, client_ip(request))


@router.post("/resend")
async def resend(current: SignedIn, request: Request, db: Db) -> dict:
    limit_auth(request)
    return await _again(db, await _waiting(db, current), client_ip(request))


@router.post("/address")
async def change_address(body: NewAddress, current: SignedIn, request: Request, db: Db) -> dict:
    """For a typo at sign-up. It answers exactly like a sign-up with that address would."""
    limit_auth(request)
    user = await _waiting(db, current)
    if body.email == user.email:
        return await _again(db, user, client_ip(request))
    if get_settings().is_admin(body.email):
        raise email_taken()
    await free_address(db, body.email)
    user.email = body.email
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise email_taken() from None
    # A reset link in the old inbox must not open the account at its new address.
    await db.execute(delete(PasswordReset).where(PasswordReset.user_id == user.id))
    await start_check(db, user, client_ip(request))
    return await _state(db, user, client_ip(request))
