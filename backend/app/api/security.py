"""The Security section of Settings: two-step login and what it needs."""

import datetime as dt
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import select, update

from app.api.auth import limit_auth
from app.api.deps import Current, CurrentUser, Db
from app.api.two_step import WRONG_CODE, WRONG_PASSKEY, Answer, use_passkey
from app.core.config import get_settings
from app.core.errors import AppError, not_found
from app.core.ratelimit import check_rate, forget
from app.core.security import verify_password
from app.db.models import AuthSession, Passkey
from app.two_step import codes, passkeys, service

router = APIRouter(prefix="/security", tags=["security"])

# How long a sign-in or a confirmation counts as fresh. Also how long setting up an app may take.
FRESH = dt.timedelta(minutes=10)
PASSWORDS_PER_HOUR = 10

KeyName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]


async def proven(current: CurrentUser, db: Db) -> Current:
    """A session alone is not enough to change security: it may be old and stolen."""
    since = dt.datetime.now(dt.UTC) - FRESH
    fresh = select(AuthSession.token_hash).where(
        AuthSession.token_hash == current.token_hash, AuthSession.proved_at > since
    )
    if not await db.scalar(fresh):
        raise AppError(403, "proof_needed", "Confirm that it is you first.")
    return current


ProvenUser = Annotated[Current, Depends(proven)]


async def reachable(current: ProvenUser) -> Current:
    """A method is only added to an account whose address was checked. A stranger who once signed up
    with it could otherwise shut its owner out, and "Continue with Google" takes the methods of an
    unchecked account away. `/auth/verify-email/start` sends the code."""
    if current.user.email_verified_at is None and get_settings().sends_email:
        raise AppError(403, "verify_first", "Verify your email first.")
    return current


ReachableUser = Annotated[Current, Depends(reachable)]


class Proof(BaseModel):
    """One of these."""

    password: str | None = Field(None, max_length=200)
    code: str | None = Field(None, max_length=100)
    credential: dict[str, Any] | None = None


class AppCode(BaseModel):
    setup: str = Field(max_length=1000)
    code: str = Field(max_length=100)


class NewPasskey(Answer):
    name: KeyName


class PasskeyName(BaseModel):
    name: KeyName


def passkey_out(passkey: Passkey) -> dict:
    return {
        "id": str(passkey.id),
        "name": passkey.name,
        "created_at": passkey.created_at,
        "last_used_at": passkey.last_used_at,
    }


@router.get("")
async def status(current: CurrentUser, db: Db) -> dict:
    """What is set up. Keys and codes are shown once, when they are made, and never here."""
    methods = await service.methods_of(db, current.user.id)
    return {
        "on": methods.on,
        "app_offered": bool(get_settings().secret_key),
        "app": methods.app and {"created_at": methods.app.created_at, "works": methods.app_works},
        "passkeys": [passkey_out(passkey) for passkey in methods.passkeys],
        "backup_codes_left": await service.backup_codes_left(db, current.user.id),
    }


# --- confirming that it is you ---


@router.post("/proof", status_code=204)
async def prove(body: Proof, current: CurrentUser, request: Request, db: Db) -> None:
    limit_auth(request)
    user = current.user
    if body.password is not None:
        # Counted for this session: a stolen one is no good place to guess a password, and wrong
        # passwords from anywhere else do not keep the owner out.
        tries = f"prove:{current.token_hash}"
        check_rate(tries, PASSWORDS_PER_HOUR, seconds=3600)
        kind, wrong = "password", "That password is not right."
        right = verify_password(body.password, user.password_hash)
        if right:
            forget(tries)
    elif body.credential is not None:
        kind, wrong = "passkey", WRONG_PASSKEY
        # The owner matters: someone could answer with a challenge and a passkey of their own.
        owner = await use_passkey(db, "prove", body.credential)
        right = owner is not None and owner.id == user.id
    else:
        kind, wrong = "app", WRONG_CODE
        code = codes.as_app_code(body.code or "")
        right = code is not None and await service.check_app_code(db, user.id, code)
    if not right:
        raise AppError(403, "bad_proof", wrong, values={"kind": kind})
    await db.execute(
        update(AuthSession)
        .where(AuthSession.token_hash == current.token_hash)
        .values(proved_at=dt.datetime.now(dt.UTC))
    )
    await db.commit()


@router.post("/proof/passkey-options")
async def proof_options(current: CurrentUser, db: Db) -> dict:
    methods = await service.methods_of(db, current.user.id)
    challenge, options = passkeys.options_to_use(methods.passkeys)
    await service.begin(db, "prove", challenge, current.user.id)
    return options


# --- authenticator app ---


@router.post("/app")
async def start_app(current: ReachableUser) -> dict:
    """The only answer with the key in it. Nothing is stored until a code from the app works:
    `setup` is the same key encrypted, for this person, and comes back with that code."""
    if not get_settings().secret_key:
        raise not_found("Authenticator app")
    secret = codes.new_secret()
    return {
        "secret": secret,
        "link": codes.app_link(secret, current.user.email),
        "setup": codes.encrypt(f"setup {current.user.id} {secret}"),
    }


@router.post("/app/confirm")
async def confirm_app(body: AppCode, current: CurrentUser, request: Request, db: Db) -> dict:
    # Only someone who proved it lately has a `setup`, so that is not asked again.
    limit_auth(request)
    opened = codes.decrypt(body.setup, max_age=int(FRESH.total_seconds())) or ""
    before, _, secret = opened.rpartition(" ")
    if before != f"setup {current.user.id}":
        raise AppError(400, "setup_expired", "This took too long. Close this window and try again.")
    code = codes.as_app_code(body.code)
    step = codes.matching_step(secret, code) if code else None
    if step is None:
        message = "That code is not right. Check that your phone shows the right time."
        raise AppError(400, "bad_code", message, values={"kind": "setup"})
    return {
        "backup_codes": await service.add_app(db, current.user, current.token_hash, secret, step)
    }


@router.delete("/app", status_code=204)
async def remove_app(current: ProvenUser, db: Db) -> None:
    await service.remove_app(db, current.user, current.token_hash)


# --- passkeys ---


@router.post("/passkeys/options")
async def new_passkey_options(current: ReachableUser, db: Db) -> dict:
    methods = await service.methods_of(db, current.user.id)
    challenge, options = passkeys.options_to_add(current.user, methods.passkeys)
    await service.begin(db, "add-passkey", challenge, current.user.id)
    return options


@router.post("/passkeys", status_code=201)
async def add_passkey(body: NewPasskey, current: CurrentUser, db: Db) -> dict:
    # The challenge was given to someone who proved it lately, so that is not asked again.
    challenge = passkeys.challenge_of(body.credential)
    begun = await service.finish(db, "add-passkey", challenge)
    mine = begun is not None and begun.user_id == current.user.id
    verified = passkeys.verify_new(body.credential, challenge) if mine else None
    if verified is None:
        message = "The passkey could not be saved. Try again."
        raise AppError(400, "bad_passkey", message, values={"kind": "new"})
    passkey = Passkey(
        user_id=current.user.id,
        credential_id=verified.credential_id,
        public_key=verified.credential_public_key,
        sign_count=verified.sign_count,
        transports=passkeys.transports_of(body.credential),
        name=body.name,
    )
    fresh = await service.add_passkey(db, current.user, current.token_hash, passkey)
    return {"passkey": passkey_out(passkey), "backup_codes": fresh}


async def own_passkey(db: Db, current: Current, passkey_id: uuid.UUID) -> Passkey:
    passkey = await db.get(Passkey, passkey_id)
    if not passkey or passkey.user_id != current.user.id:
        raise not_found("Passkey")
    return passkey


@router.patch("/passkeys/{passkey_id}")
async def rename_passkey(
    passkey_id: uuid.UUID, body: PasskeyName, current: CurrentUser, db: Db
) -> dict:
    passkey = await own_passkey(db, current, passkey_id)
    passkey.name = body.name
    await db.commit()
    return passkey_out(passkey)


@router.delete("/passkeys/{passkey_id}", status_code=204)
async def remove_passkey(passkey_id: uuid.UUID, current: ProvenUser, db: Db) -> None:
    await own_passkey(db, current, passkey_id)
    await service.remove_passkey(db, current.user, current.token_hash, passkey_id)


# --- backup codes and turning it off ---


@router.post("/backup-codes")
async def new_backup_codes(current: ProvenUser, db: Db) -> dict:
    return {"backup_codes": await service.new_backup_codes(db, current.user, current.token_hash)}


@router.delete("/two-step", status_code=204)
async def turn_off(current: ProvenUser, db: Db) -> None:
    await service.turn_off(db, current.user, current.token_hash)
