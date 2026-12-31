import datetime as dt
import uuid
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.ratelimit import check_rates
from app.core.security import hash_token
from app.db.models import AuthSession, User, Workspace
from app.db.session import get_db

COOKIE = "ams_session"

Db = Annotated[AsyncSession, Depends(get_db)]


@dataclass
class Current:
    user: User
    workspace_id: uuid.UUID
    token_hash: str


def check_origin(request: Request) -> None:
    """Browsers send cookies by themselves, so check who is asking before changing anything."""
    origin = request.headers.get("origin")
    if (
        request.method not in ("GET", "HEAD")
        and origin
        and origin.rstrip("/") not in get_settings().origins
    ):
        raise AppError(403, "bad_origin", "This request came from an unknown site.")


async def get_signed_in(request: Request, db: Db) -> Current:
    """Who is signed in, even while the account waits for its email check. Only the few endpoints
    that person needs may use this. Everything else takes `CurrentUser`."""
    header = request.headers.get("authorization", "")
    token = header.removeprefix("Bearer ") if header.startswith("Bearer ") else None
    if token is None:
        token = request.cookies.get(COOKIE)
        check_origin(request)
    if token:
        row = (
            await db.execute(
                select(User, Workspace.id, AuthSession.token_hash)
                .join(AuthSession, AuthSession.user_id == User.id)
                .join(Workspace, Workspace.owner_id == User.id)
                .where(
                    AuthSession.token_hash == hash_token(token),
                    AuthSession.expires_at > dt.datetime.now(dt.UTC),
                )
            )
        ).first()
        if row:
            return Current(*row)
    raise AppError(401, "unauthorized", "Sign in to continue.")


SignedIn = Annotated[Current, Depends(get_signed_in)]


async def get_current(current: SignedIn) -> Current:
    if current.user.email_check_due:
        raise AppError(403, "verify_email", "Verify your email to continue.")
    return current


CurrentUser = Annotated[Current, Depends(get_current)]


def client_ip(request: Request) -> str:
    """The visitor's address: the first entry of X-Forwarded-For, which Vercel writes. Someone who
    calls the API directly can write anything there, so limits use `limit_visitor`."""
    return request.client.host if request.client else "unknown"


def limit_visitor(request: Request, what: str, per_minute: int) -> None:
    """Per visitor, and per address that Cloudflare saw. That one cannot be invented, but many
    visitors share the addresses of Vercel, so it allows ten times as much."""
    limits = [(f"{what}:{client_ip(request)}", per_minute)]
    if seen := request.headers.get("cf-connecting-ip"):
        limits.append((f"{what}-via:{seen}", 10 * per_minute))
    # A refused request counts for neither, so invented addresses leave nothing in memory.
    check_rates(limits)
