"""The second step of a sign-in, passkeys on the sign-in page, and the password after a backup code.

Setting any of it up is in `security.py`.
"""

import datetime as dt
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select, update

from app.api.auth import (
    NEW_PASSWORD,
    SECOND_STEP,
    Password,
    account_out,
    allow_new_password,
    limit_auth,
    save_new_password,
    start_session,
    use_reset,
)
from app.api.deps import COOKIE, Db, check_origin, limit_visitor
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import hash_token
from app.db.models import Passkey, PasswordReset, User
from app.two_step import codes, notices, passkeys, service

router = APIRouter(prefix="/auth", tags=["auth"], dependencies=[Depends(check_origin)])

WRONG_CODE = "That code is not right. Codes change every 30 seconds, and each one works once."
WRONG_PASSKEY = "That passkey did not work. Try again, or sign in another way."


class Code(BaseModel):
    code: str = Field(min_length=1, max_length=100)


class Answer(BaseModel):
    """What the browser returns for a passkey. `app/two_step/passkeys.py` checks it."""

    credential: dict[str, Any]


class NewPassword(BaseModel):
    password: Password


class NotMe(BaseModel):
    token: str


def _start_again(reason: Literal["time", "tries"] = "time") -> AppError:
    why = "Too many wrong codes." if reason == "tries" else "This sign-in took too long."
    return AppError(401, "sign_in_again", f"{why} Sign in again.", values={"reason": reason})


async def _asked(request: Request, db: Db) -> User:
    user = await service.second_step_of(db, request.cookies.get(SECOND_STEP, ""))
    if not user:
        raise _start_again()
    return user


@router.get("/second-step")
async def second_step(request: Request, db: Db) -> dict:
    user = await _asked(request, db)
    return {"second_step": (await service.methods_of(db, user.id)).choices()}


@router.post("/second-step")
async def check_second_step(body: Code, request: Request, response: Response, db: Db) -> dict:
    limit_auth(request)
    user = await _asked(request, db)
    token = request.cookies[SECOND_STEP]
    left = await service.count_try(db, token)
    if left is None:
        raise _start_again("tries")
    code = codes.as_app_code(body.code)
    if code and await service.check_app_code(db, user.id, code):
        await _step_done(db, token, response)
        await start_session(db, user, response)
        return account_out(user)
    # Two things are proven now, so this new password also signs in. It would not end otherwise:
    # the next sign-in would need another backup code, and that another new password.
    if not code and await service.spend_backup_code(db, user, body.code):
        await _step_done(db, token, response)
        return await allow_new_password(db, user, response, signs_in=True)
    if left == 0:
        raise _start_again("tries")
    if code:
        raise AppError(401, "bad_code", WRONG_CODE, values={"kind": "app"})
    raise AppError(401, "bad_code", "That backup code is not right.", values={"kind": "backup"})


async def _step_done(db: Db, token: str, response: Response) -> None:
    await service.finish(db, "second-step", token)
    response.delete_cookie(SECOND_STEP)


@router.post("/second-step/passkey-options")
async def second_step_passkey(request: Request, db: Db) -> dict:
    """Only the passkeys of this person. `/auth/passkey` checks the answer."""
    user = await _asked(request, db)
    challenge, options = passkeys.options_to_use((await service.methods_of(db, user.id)).passkeys)
    await service.begin(db, "use-passkey", challenge, user.id)
    return options


@router.post("/passkey-options")
async def passkey_options(request: Request, db: Db) -> dict:
    """The sign-in page asks for these when it opens, so they do not count as an attempt."""
    limit_visitor(request, "passkey", 3 * get_settings().auth_per_minute)
    challenge, options = passkeys.options_to_use()
    await service.begin(db, "use-passkey", challenge)
    return options


async def use_passkey(db: Db, purpose: service.Purpose, credential: dict) -> User | None:
    """The owner of the passkey, if the answer proves that they are here, now, for this purpose."""
    challenge = passkeys.challenge_of(credential)
    begun = await service.finish(db, purpose, challenge)
    passkey = await db.scalar(
        select(Passkey).where(Passkey.credential_id == passkeys.id_of(credential))
    )
    if not begun or not passkey:
        return None
    # A challenge made for one person is not answered by someone else's passkey.
    if begun.user_id and begun.user_id != passkey.user_id:
        return None
    count = passkeys.verify_use(credential, challenge, passkey)
    if count is None:
        return None
    await db.execute(
        update(Passkey)
        .where(Passkey.id == passkey.id)
        .values(sign_count=count, last_used_at=dt.datetime.now(dt.UTC))
    )
    await db.commit()
    return await db.get(User, passkey.user_id)


@router.post("/passkey")
async def sign_in_with_passkey(body: Answer, request: Request, response: Response, db: Db) -> dict:
    """Both steps in one: the device is something you have, and it checked who is holding it."""
    limit_auth(request)
    user = await use_passkey(db, "use-passkey", body.credential)
    if not user:
        raise AppError(401, "bad_passkey", WRONG_PASSKEY, values={"kind": "use"})
    if token := request.cookies.get(SECOND_STEP):
        await _step_done(db, token, response)
    await start_session(db, user, response)
    return account_out(user)


# --- a new password, after a backup code or a change that was someone else's ---


@router.post("/not-me")
async def not_me(body: NotMe, request: Request, response: Response, db: Db) -> dict:
    """The button in an email about a change. It proves only that someone reads the mailbox, so it
    gives a new password and signs nobody in."""
    limit_auth(request)
    user = await service.take_back(db, body.token)
    if not user:
        message = "This link does not work anymore. It works once, for 3 days."
        raise AppError(400, "notice_over", message)
    for cookie in (COOKIE, SECOND_STEP):
        response.delete_cookie(cookie)
    return await allow_new_password(db, user, response, signs_in=False)


@router.get("/new-password")
async def new_password(request: Request, db: Db) -> dict:
    found = await db.execute(
        select(User.id, User.password_hash, PasswordReset.signs_in)
        .join(PasswordReset, PasswordReset.user_id == User.id)
        .where(
            PasswordReset.token_hash == hash_token(request.cookies.get(NEW_PASSWORD, "")),
            PasswordReset.expires_at > dt.datetime.now(dt.UTC),
        )
    )
    if not (row := found.first()):
        raise _start_again()
    return {
        "has_password": row.password_hash is not None,
        "signs_in": row.signs_in,
        "older_changes": await notices.older_changes(db, row.id),
    }


@router.post("/new-password")
async def set_new_password(body: NewPassword, request: Request, response: Response, db: Db) -> dict:
    limit_auth(request)
    reset = await use_reset(db, request.cookies.get(NEW_PASSWORD, ""))
    if not reset:
        raise _start_again()
    user, signs_in = reset
    await save_new_password(db, user, body.password)
    response.delete_cookie(NEW_PASSWORD)
    if signs_in:
        await start_session(db, user, response)
    return {"account": account_out(user) if signs_in else None}
