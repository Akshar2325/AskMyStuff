"""Sign in with Google: the OAuth code flow with state and PKCE, offered when its keys are set."""

import base64
import datetime as dt
import hashlib
import logging
import re
import secrets
from typing import Annotated
from urllib.parse import quote, unquote, urlencode

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, StringConstraints, ValidationError
from sqlalchemy import delete, select

from app.api.auth import first_step_done, limit_auth
from app.api.deps import Db
from app.api.email_check import confirm_address
from app.core.config import get_settings
from app.core.errors import not_found
from app.core.security import new_token
from app.db.models import AuthSession, McpCode, McpConnection, PasswordReset, User, Workspace
from app.two_step import service as two_step

router = APIRouter(prefix="/auth", tags=["auth"])
log = logging.getLogger(__name__)

AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN = "https://oauth2.googleapis.com/token"  # noqa: S105 (an address, not a secret)
PROFILE = "https://openidconnect.googleapis.com/v1/userinfo"
COOKIE = "ams_google"


class Profile(BaseModel):
    sub: Annotated[str, StringConstraints(min_length=1)]
    email: Annotated[str, StringConstraints(to_lower=True, min_length=3)]
    email_verified: bool = False
    name: str = ""


def _safe_next(path: str) -> str:
    """Only our own pages, by the same rule as `frontend/lib/safe-next.ts`."""
    return path if re.match(r"/(app|connect)(?![^/?#])", path) and "\\" not in path else "/app"


def _callback() -> str:
    # Through the website, so the cookies belong to the website.
    return f"{get_settings().web_url}/api/v1/auth/google/callback"


@router.get("/options")
async def options() -> dict:
    """Which ways to sign in this server offers."""
    return {"google": get_settings().google_sign_in}


@router.get("/google")
async def start(request: Request, next: str = "") -> RedirectResponse:
    settings = get_settings()
    if not settings.google_sign_in:
        raise not_found("Google sign-in")
    limit_auth(request)
    state, verifier = new_token(), secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
    query = {
        "client_id": settings.google_client_id,
        "redirect_uri": _callback(),
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "code_challenge": challenge.rstrip(b"=").decode(),
        "code_challenge_method": "S256",
        "prompt": "select_account",
    }
    response = RedirectResponse(f"{AUTHORIZE}?{urlencode(query)}", 302)
    after = quote(_safe_next(next), safe="")
    response.set_cookie(
        COOKIE,
        # A browser drops a cookie over 4 KB. Then nobody could sign in at all.
        f"{state}.{verifier}.{after if len(after) < 3500 else ''}",
        max_age=600,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
    )
    return response


async def _profile(code: str, verifier: str) -> Profile:
    settings = get_settings()
    async with httpx.AsyncClient(timeout=15) as client:
        form = {
            "client_id": settings.google_client_id,
            "client_secret": settings.google_client_secret,
            "code": code,
            "code_verifier": verifier,
            "grant_type": "authorization_code",
            "redirect_uri": _callback(),
        }
        tokens = (await client.post(TOKEN, data=form)).raise_for_status().json()
        headers = {"Authorization": f"Bearer {tokens['access_token']}"}
        answer = (await client.get(PROFILE, headers=headers)).raise_for_status()
        return Profile.model_validate(answer.json())


def _anyone_may_have_made_it(user: User) -> bool:
    """Nobody has shown that this account's address is theirs, so a stranger may have made it."""
    return user.email_verified_at is None


async def _user_for(db: Db, profile: Profile) -> User:
    user = await db.scalar(select(User).where(User.google_id == profile.sub))
    if user:
        return user
    user = await db.scalar(select(User).where(User.email == profile.email).with_for_update())
    if user:
        user.google_id = profile.sub
        if _anyone_may_have_made_it(user):
            # Google says this person owns the address: the old password and sessions stop working.
            user.password_hash = None
            for table in (AuthSession, PasswordReset, McpConnection, McpCode):
                await db.execute(delete(table).where(table.user_id == user.id))
            # Their second step too, or a stranger could lock the owner out of this address.
            await two_step.forget_methods(db, user.id)
        await confirm_address(db, user)
        return user
    name = " ".join(profile.name.split())[:80] or profile.email.partition("@")[0][:80]
    now = dt.datetime.now(dt.UTC)
    user = User(email=profile.email, name=name, google_id=profile.sub, email_verified_at=now)
    db.add(user)
    await db.flush()
    db.add(Workspace(owner_id=user.id, name="Personal"))
    return user


@router.get("/google/callback")
async def callback(request: Request, db: Db, code: str = "", state: str = "") -> RedirectResponse:
    web = get_settings().web_url
    expected, verifier, after = [*request.cookies.get(COOKIE, "").split(".", 2), "", ""][:3]
    failed = RedirectResponse(f"{web}/sign-in?error=google", 302)
    failed.delete_cookie(COOKIE)
    if not get_settings().google_sign_in or not code or not verifier:
        return failed
    if not secrets.compare_digest(state.encode(), expected.encode()):
        return failed
    try:
        profile = await _profile(code, verifier)
    except (httpx.HTTPError, ValidationError, KeyError, ValueError):
        log.exception("google sign-in failed")
        return failed
    if not profile.email_verified:
        return failed
    user = await _user_for(db, profile)
    after = _safe_next(unquote(after))
    response = RedirectResponse(f"{web}{after}", 302)
    response.delete_cookie(COOKIE)
    if "second_step" in await first_step_done(db, user, response):
        response.headers["location"] = f"{web}/sign-in/two-step?{urlencode({'next': after})}"
    return response
