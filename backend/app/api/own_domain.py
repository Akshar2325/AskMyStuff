"""Settings, "Your own domain": connecting it, and how shared chats look on it.

What visitors get is in shares.py.
"""

import contextlib
import datetime as dt
from typing import Literal

import httpx
from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select

from app import storage
from app.api.deps import CurrentUser, Db, limit_visitor
from app.core.config import get_settings
from app.core.errors import AppError, not_found
from app.core.ratelimit import check_rate
from app.db.models import OwnDomain, ShareLook, User
from app.domains import hosted, pictures, service

router = APIRouter(prefix="/own-domain", tags=["own domain"])

CONNECTS_PER_HOUR = 10
CHECKS_PER_MINUTE = 12
CHANGES_PER_MINUTE = 20
ASKS_PER_MINUTE = 600
# Two open tabs do not ask the provider twice.
FRESH = dt.timedelta(seconds=5)


class Connect(BaseModel):
    name: str = Field(max_length=300)
    # One of the ways in `providers`. Without it, the first one that has room.
    provider: Literal["hosted", "caddy"] | None = None


class Look(BaseModel):
    name: str | None = Field(max_length=60)
    accent: Literal["yellow", "mint", "peach", "blue"]

    @field_validator("name")
    @classmethod
    def _tidy(cls, name: str | None) -> str | None:
        return " ".join(name.split()) or None if name else None


def picture_path(token: str | None, kind: pictures.Kind) -> str | None:
    """On the website, because the pages there load pictures only from their own address."""
    return f"/share/picture/{token}.{pictures.ENDING[kind]}" if token else None


def look_out(look: ShareLook | None) -> dict:
    return {
        "name": look.name if look else None,
        "accent": look.accent if look else "yellow",
        "logo": picture_path(look.logo, "logo") if look else None,
        "preview": picture_path(look.preview, "preview") if look else None,
    }


def domain_out(domain: OwnDomain) -> dict:
    until = service.kept_until(domain)
    return {
        "name": domain.name,
        "provider": domain.provider,
        "status": domain.status,
        "records": domain.records,
        "checked_at": domain.checked_at.isoformat(),
        "kept_until": until.isoformat() if until else None,
    }


def _offered() -> None:
    if not get_settings().own_domains:
        raise not_found("Page")


@router.get("")
async def get_own_domain(current: CurrentUser, db: Db) -> dict:
    if not get_settings().own_domains:
        return {"offered": False, "domain": None, "providers": [], "look": look_out(None)}
    domain = await service.of_user(db, current.user.id)
    look = await db.get(ShareLook, current.user.id)
    providers = await service.places(db)
    return {
        "offered": bool(domain or providers),
        "domain": domain_out(domain) if domain else None,
        "providers": providers,
        "look": look_out(look),
    }


@router.post("", status_code=201)
async def connect(body: Connect, current: CurrentUser, db: Db) -> dict:
    _offered()
    check_rate(f"own-domain:{current.user.id}", CONNECTS_PER_HOUR, 3600)
    await db.close()  # the provider can take a while, and no connection waits for it
    return domain_out(await service.connect(current.user.id, body.name, body.provider))


@router.get("/allowed")
async def allowed(domain: str, request: Request) -> Response:
    """Caddy asks this before it gets or renews a certificate. Anyone may ask: the answer says no
    more than opening the domain would."""
    limit_visitor(request, "caddy-asks", ASKS_PER_MINUTE)
    found = len(domain) <= 253 and await service.may_have_certificate(domain)
    return Response(status_code=200 if found else 404)


@router.post("/check")
async def check(current: CurrentUser, db: Db) -> dict:
    _offered()
    check_rate(f"own-domain-check:{current.user.id}", CHECKS_PER_MINUTE)
    domain = await service.of_user(db, current.user.id)
    if not domain:
        raise not_found("Domain")
    await db.close()
    if domain.checked_at > max(domain.created_at, dt.datetime.now(dt.UTC) - FRESH):
        return domain_out(domain)
    try:
        return domain_out(await service.check(domain))
    except hosted.ProviderDown:
        raise service.down() from None
    except hosted.ProviderRefused:
        raise service.refused() from None  # it was removed at the provider, and does not go back


@router.delete("", status_code=204)
async def disconnect(current: CurrentUser, db: Db) -> None:
    await db.close()
    await service.disconnect(current.user.id)


# --- the look


async def _own_look(db: Db, current: CurrentUser) -> ShareLook:
    """Two changes at once wait for each other, so no picture is left behind without a row."""
    await db.execute(select(User.id).where(User.id == current.user.id).with_for_update())
    look = await db.get(ShareLook, current.user.id)
    if not look:
        look = ShareLook(user_id=current.user.id, accent="yellow")
        db.add(look)
    return look


@router.put("/look")
async def save_look(body: Look, current: CurrentUser, db: Db) -> dict:
    _offered()
    check_rate(f"look:{current.user.id}", CHANGES_PER_MINUTE)
    look = await _own_look(db, current)
    look.name, look.accent = body.name, body.accent
    await db.commit()
    return look_out(look)


@router.put("/pictures/{kind}")
async def save_picture(kind: pictures.Kind, request: Request, current: CurrentUser, db: Db) -> dict:
    _offered()
    check_rate(f"look:{current.user.id}", CHANGES_PER_MINUTE)
    await db.close()
    data = bytearray()
    async for part in request.stream():
        data += part
        if len(data) > pictures.MAX_MB * 1024 * 1024:
            raise AppError(
                413,
                "picture_too_large",
                f"This picture is over the {pictures.MAX_MB} MB limit.",
                values={"limit": pictures.MAX_MB},
            )
    token = await pictures.save(bytes(data), kind)
    return await _swap_picture(kind, token, current, db)


@router.delete("/pictures/{kind}")
async def delete_picture(kind: pictures.Kind, current: CurrentUser, db: Db) -> dict:
    return await _swap_picture(kind, None, current, db)


async def _swap_picture(
    kind: pictures.Kind, token: str | None, current: CurrentUser, db: Db
) -> dict:
    look = await _own_look(db, current)
    old = getattr(look, kind)
    setattr(look, kind, token)
    await db.commit()
    if old:
        # Its address is gone with the row, whatever happens to the file.
        with contextlib.suppress(httpx.HTTPError, OSError):
            await storage.delete(pictures.key(old, kind))
    return look_out(look)


async def delete_pictures(db: Db, user_id) -> None:
    """For an account that is being deleted."""
    if look := await db.get(ShareLook, user_id):
        for kind in pictures.ENDING:
            if token := getattr(look, kind):
                await storage.delete(pictures.key(token, kind))
