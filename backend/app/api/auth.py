import datetime as dt
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Request, Response
from pydantic import AfterValidator, BaseModel, EmailStr, Field
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from app import storage
from app.agent.models import chat_models
from app.api.deps import (
    COOKIE,
    Current,
    CurrentUser,
    Db,
    SignedIn,
    client_ip,
    limit_visitor,
)
from app.api.email_check import free_address, start_check
from app.api.own_domain import delete_pictures
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.mail import keep_trying, send_reset_link
from app.core.ratelimit import check_rate, seconds_left
from app.core.security import hash_password, hash_token, new_token, verify_password
from app.db.models import (
    AuthSession,
    Document,
    McpCode,
    McpConnection,
    PasswordReset,
    Thread,
    User,
    Workspace,
)
from app.domains import service as own_domains
from app.ingestion.figure_jobs import stored_paths
from app.two_step import service as two_step

router = APIRouter(tags=["auth"])

# Both hold a random token for ten minutes: a sign-in that waits for its second step, and
# permission to choose a new password after a backup code.
SECOND_STEP = "ams_second_step"
NEW_PASSWORD = "ams_new_password"  # noqa: S105 (the name of a cookie)

RESET_EMAILS_PER_HOUR = 5


def _filled(value: str) -> str:
    value = " ".join(value.split())
    if not value:
        raise ValueError("cannot be empty")
    return value


Email = Annotated[EmailStr, AfterValidator(str.lower)]
Password = Annotated[str, Field(min_length=8, max_length=200)]
Name = Annotated[str, Field(max_length=80), AfterValidator(_filled)]


class SignUp(BaseModel):
    name: Name
    email: Email
    password: Password


class SignIn(BaseModel):
    email: Email
    password: str = Field(max_length=200)


class Forgot(BaseModel):
    email: Email


class Reset(BaseModel):
    token: str
    password: Password


class AccountUpdate(BaseModel):
    name: Name | None = None
    memory_enabled: bool | None = None
    memory_auto: bool | None = None
    onboarded: bool | None = None


class DeleteAccount(BaseModel):
    password: str = ""


def account_out(user: User) -> dict:
    return {
        "id": str(user.id),
        "email": user.email,
        "name": user.name,
        "memory_enabled": user.memory_enabled,
        "memory_auto": user.memory_auto,
        "onboarded": user.onboarded,
        "has_password": user.password_hash is not None,
        "ai_mode": get_settings().ai_mode,
        "chat_models": chat_models(),
        "is_admin": get_settings().is_admin(user.email),
        "email_check_due": user.email_check_due,
    }


def set_cookie(response: Response, name: str, value: str, life: dt.timedelta) -> None:
    response.set_cookie(
        name,
        value,
        max_age=int(life.total_seconds()),
        httponly=True,
        samesite="lax",
        secure=get_settings().cookie_secure,
    )


async def start_session(db: Db, user: User, response: Response) -> None:
    """Only when every step is done. After a password or Google, call `first_step_done`."""
    token, life = new_token(), dt.timedelta(days=get_settings().session_days)
    await db.execute(
        delete(AuthSession).where(
            AuthSession.user_id == user.id, AuthSession.expires_at < dt.datetime.now(dt.UTC)
        )
    )
    db.add(
        AuthSession(
            token_hash=hash_token(token),
            user_id=user.id,
            expires_at=dt.datetime.now(dt.UTC) + life,
        )
    )
    await db.commit()
    set_cookie(response, COOKIE, token, life)


async def first_step_done(db: Db, user: User, response: Response) -> dict:
    """The password or Google was right. Signs in, or asks for the second step if that is on."""
    methods = await two_step.methods_of(db, user.id)
    if not methods.on:
        await start_session(db, user, response)
        return account_out(user)
    token = new_token()
    await two_step.begin(db, "second-step", token, user.id)
    set_cookie(response, SECOND_STEP, token, two_step.LIFE)
    return {"second_step": methods.choices()}


async def allow_new_password(db: Db, user: User, response: Response, signs_in: bool) -> dict:
    """After a backup code, because someone who needs one has lost something."""
    token, expires = new_token(), dt.datetime.now(dt.UTC) + two_step.LIFE
    db.add(
        PasswordReset(
            token_hash=hash_token(token), user_id=user.id, expires_at=expires, signs_in=signs_in
        )
    )
    await db.commit()
    set_cookie(response, NEW_PASSWORD, token, two_step.LIFE)
    return {"new_password": True}


async def use_reset(db: Db, token: str) -> tuple[User, bool] | None:
    """Takes the permission for a new password out, so it works once. Returns whose it is, and if
    saving the password signs in. The user is locked first, like everywhere else, so two links at
    once do not wait for each other."""
    valid = (
        PasswordReset.token_hash == hash_token(token),
        PasswordReset.expires_at > dt.datetime.now(dt.UTC),
    )
    owner = select(PasswordReset.user_id).where(*valid).scalar_subquery()
    user = await db.scalar(select(User).where(User.id == owner).with_for_update())
    signs_in = await db.scalar(
        delete(PasswordReset).where(*valid).returning(PasswordReset.signs_in)
    )
    return None if user is None or signs_in is None else (user, signs_in)


async def save_new_password(db: Db, user: User, password: str) -> None:
    user.password_hash = hash_password(password)
    # Sign out everywhere: the old password may be known to someone else. They may also have
    # connected an app or made a key.
    for table in (AuthSession, PasswordReset, McpConnection, McpCode):
        await db.execute(delete(table).where(table.user_id == user.id))
    await two_step.password_changed(db, user.id)
    await two_step.save(db, user, "password_changed")


def limit_auth(request: Request) -> None:
    limit_visitor(request, "auth", get_settings().auth_per_minute)


def email_taken() -> AppError:
    return AppError(
        409, "email_taken", "An account with this email already exists. Sign in instead."
    )


@router.post("/auth/sign-up", status_code=201)
async def sign_up(body: SignUp, request: Request, response: Response, db: Db) -> dict:
    limit_auth(request)
    # The check of the address is skipped when no email can be sent, so an owner's address can never
    # be claimed this way.
    if get_settings().is_admin(body.email):
        raise email_taken()
    await free_address(db, body.email)
    user = User(
        email=body.email,
        name=body.name,
        password_hash=hash_password(body.password),
        email_check_due=get_settings().sends_email,
    )
    db.add(user)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise email_taken() from None
    db.add(Workspace(owner_id=user.id, name="Personal"))
    await start_session(db, user, response)
    if user.email_check_due:
        await start_check(db, user, client_ip(request))
    return account_out(user)


@router.post("/auth/sign-in")
async def sign_in(body: SignIn, request: Request, response: Response, db: Db) -> dict:
    limit_auth(request)
    # Also per account, so many addresses together cannot guess one password.
    check_rate(f"sign-in:{body.email}", get_settings().auth_per_minute)
    user = await db.scalar(select(User).where(User.email == body.email))
    if verify_password(body.password, user.password_hash if user else None):
        return await first_step_done(db, user, response)
    # A backup code also fits in the password field. It proves one thing only, so it gives a new
    # password and no more: two-step login stays on, and signing in comes after. The last one is
    # kept for that sign-in, or this new password would lock its owner out.
    if await two_step.spend_backup_code(db, user, body.password, keep_last=True):
        return await allow_new_password(db, user, response, signs_in=False)
    raise AppError(401, "bad_credentials", "That email and password do not match.")


@router.post("/auth/sign-out", status_code=204)
async def sign_out(current: SignedIn, response: Response, db: Db) -> None:
    await db.execute(delete(AuthSession).where(AuthSession.token_hash == current.token_hash))
    await db.commit()
    response.delete_cookie(COOKIE)


@router.post("/auth/forgot-password", status_code=202)
async def forgot_password(
    body: Forgot, request: Request, background: BackgroundTasks, db: Db
) -> dict:
    limit_auth(request)
    # Locked, so the address cannot change between here and the email. See change_address.
    user = await db.scalar(select(User).where(User.email == body.email).with_for_update())
    limit = (f"reset:{body.email}", RESET_EMAILS_PER_HOUR, 3600)
    if user and not seconds_left(*limit):
        check_rate(*limit)
        token = new_token()
        expires = dt.datetime.now(dt.UTC) + dt.timedelta(hours=1)
        db.add(PasswordReset(token_hash=hash_token(token), user_id=user.id, expires_at=expires))
        await db.commit()
        link = f"{get_settings().web_url}/reset-password?token={token}"
        background.add_task(keep_trying, send_reset_link, user.email, link)
    # The same answer either way, so nobody can test which emails have accounts. After five emails
    # in an hour as well: their links still work.
    return {"message": "If that email has an account, a reset link is on its way."}


@router.post("/auth/reset-password", status_code=204)
async def reset_password(body: Reset, request: Request, db: Db) -> None:
    limit_auth(request)
    reset = await use_reset(db, body.token)
    if not reset:
        raise AppError(
            400,
            "bad_link",
            "This reset link has expired. Ask for a new one.",
            values={"kind": "reset"},
        )
    await save_new_password(db, reset[0], body.password)


@router.get("/account")
async def get_account(current: SignedIn) -> dict:
    return account_out(current.user)


@router.patch("/account")
async def update_account(body: AccountUpdate, current: CurrentUser, db: Db) -> dict:
    for field, value in body.model_dump(exclude_none=True).items():
        setattr(current.user, field, value)
    await db.commit()
    return account_out(current.user)


async def _delete_files(db: Db, current: Current) -> None:
    rows = await db.execute(
        select(Document.id, Document.storage_path).where(
            Document.workspace_id == current.workspace_id
        )
    )
    documents = rows.all()
    pictures = await stored_paths(db, *(document_id for document_id, _ in documents))
    for path in [*(path for _, path in documents), *pictures]:
        await storage.delete(path)
    await delete_pictures(db, current.user.id)


@router.delete("/account", status_code=204)
async def delete_account(
    body: DeleteAccount, current: SignedIn, response: Response, db: Db
) -> None:
    has_password = current.user.password_hash is not None
    if has_password and not verify_password(body.password, current.user.password_hash):
        raise AppError(403, "wrong_password", "That password is not right.")
    await _delete_files(db, current)
    # The chats first, in the order in which a note after an answer locks them: chat, then person.
    # The other way round, each could wait for the other.
    own = select(Thread.id).where(Thread.workspace_id == current.workspace_id)
    await db.execute(own.order_by(Thread.id).with_for_update())
    await db.delete(current.user)  # everything else goes with it
    await db.commit()
    own_domains.wake()  # a domain of this account has to be taken off the provider too
    response.delete_cookie(COOKIE)
