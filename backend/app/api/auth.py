import datetime as dt
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Request, Response
from pydantic import AfterValidator, BaseModel, EmailStr, Field
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from app import storage
from app.api.deps import COOKIE, Current, CurrentUser, Db, SignedIn, client_ip
from app.api.email_check import free_address, limit_emails, send_check
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.mail import send_reset_link, send_security_notice
from app.core.ratelimit import check_rate
from app.core.security import hash_password, hash_token, new_token, verify_password
from app.db.models import AuthSession, Document, PasswordReset, User, Workspace

router = APIRouter(tags=["auth"])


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
    onboarded: bool | None = None


class DeleteAccount(BaseModel):
    password: str = ""


def account_out(user: User) -> dict:
    return {
        "id": str(user.id),
        "email": user.email,
        "name": user.name,
        "memory_enabled": user.memory_enabled,
        "onboarded": user.onboarded,
        "has_password": user.password_hash is not None,
        "ai_mode": get_settings().ai_mode,
        "is_admin": get_settings().is_admin(user.email),
        "email_check_due": user.email_check_due,
    }


async def start_session(db: Db, user: User, response: Response) -> None:
    settings = get_settings()
    token, life = new_token(), dt.timedelta(days=settings.session_days)
    db.add(
        AuthSession(
            token_hash=hash_token(token),
            user_id=user.id,
            expires_at=dt.datetime.now(dt.UTC) + life,
        )
    )
    await db.commit()
    response.set_cookie(
        COOKIE,
        token,
        max_age=int(life.total_seconds()),
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
    )


def limit_auth(request: Request) -> None:
    check_rate(f"auth:{client_ip(request)}", get_settings().auth_per_minute)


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
    if user.email_check_due:
        limit_emails(user, client_ip(request))
    db.add(Workspace(owner_id=user.id, name="Personal"))
    await start_session(db, user, response)
    if user.email_check_due:
        await send_check(db, user)
    return account_out(user)


@router.post("/auth/sign-in")
async def sign_in(body: SignIn, request: Request, response: Response, db: Db) -> dict:
    limit_auth(request)
    # Also per account, so many addresses together cannot guess one password.
    check_rate(f"sign-in:{body.email}", get_settings().auth_per_minute)
    user = await db.scalar(select(User).where(User.email == body.email))
    if not verify_password(body.password, user.password_hash if user else None):
        raise AppError(401, "bad_credentials", "That email and password do not match.")
    await db.execute(
        delete(AuthSession).where(
            AuthSession.user_id == user.id, AuthSession.expires_at < dt.datetime.now(dt.UTC)
        )
    )
    await start_session(db, user, response)
    return account_out(user)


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
    if user:
        token = new_token()
        expires = dt.datetime.now(dt.UTC) + dt.timedelta(hours=1)
        db.add(PasswordReset(token_hash=hash_token(token), user_id=user.id, expires_at=expires))
        await db.commit()
        link = f"{get_settings().web_url}/reset-password?token={token}"
        background.add_task(send_reset_link, user.email, link)
    # The same answer either way, so nobody can test which emails have accounts.
    return {"message": "If that email has an account, a reset link is on its way."}


@router.post("/auth/reset-password", status_code=204)
async def reset_password(
    body: Reset, request: Request, background: BackgroundTasks, db: Db
) -> None:
    limit_auth(request)
    reset = await db.get(PasswordReset, hash_token(body.token))
    if not reset or reset.expires_at < dt.datetime.now(dt.UTC):
        raise AppError(400, "bad_link", "This reset link has expired. Ask for a new one.")
    user = await db.get(User, reset.user_id)
    user.password_hash = hash_password(body.password)
    # Sign out everywhere: the old password may be known to someone else.
    await db.execute(delete(AuthSession).where(AuthSession.user_id == user.id))
    await db.execute(delete(PasswordReset).where(PasswordReset.user_id == user.id))
    await db.commit()
    background.add_task(
        send_security_notice,
        user.email,
        "Your password was changed",
        "A reset link from an email was used to choose a new password for your account.",
    )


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
    paths = await db.scalars(
        select(Document.storage_path).where(Document.workspace_id == current.workspace_id)
    )
    for path in paths:
        await storage.delete(path)


@router.delete("/account", status_code=204)
async def delete_account(
    body: DeleteAccount, current: SignedIn, response: Response, db: Db
) -> None:
    has_password = current.user.password_hash is not None
    if has_password and not verify_password(body.password, current.user.password_hash):
        raise AppError(403, "bad_credentials", "That password is not right.")
    await _delete_files(db, current)
    await db.delete(current.user)  # everything else goes with it
    await db.commit()
    response.delete_cookie(COOKIE)
