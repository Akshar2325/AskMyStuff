"""The apps that ask for access, and where they may be sent back to.

An app says who it is in one of two ways. Its id is an https address with a small JSON document
about it (a Client ID Metadata Document, what the MCP specification asks for since 2026-07-28), or
it registered itself before and got an id from us. Either way the name is only a claim.
"""

import datetime as dt
import re
import time
from dataclasses import dataclass
from urllib.parse import urlsplit

from sqlalchemy import delete, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.security import new_token
from app.db.models import McpClient, McpConnection
from app.ingestion.web import fetch_json

NAME_LENGTH = 60
MAX_REDIRECTS = 5
MAX_REDIRECT = 500  # characters
UNUSED = dt.timedelta(hours=2)  # someone may have to sign up first
FORGOTTEN = dt.timedelta(days=90)
CACHE_SECONDS = 600
MAX_CACHED = 200

LOOPBACK = {"localhost", "127.0.0.1", "::1"}
# Programs whose address opens the program itself. Any other program can use a name with a dot in
# it, as RFC 8252 says. "javascript" and "data" must never get in here.
PROGRAMS = {"cursor", "vscode", "vscode-insiders", "windsurf", "zed", "raycast", "warp", "goose"}
# What an address is made of. Browsers and Python read other characters in different ways.
ADDRESS = re.compile(r"[A-Za-z0-9\-._~:/?\[\]@!$&'()*+,;=%]{1,2000}")


@dataclass
class Client:
    id: str
    name: str
    redirect_uris: list[str]
    website: str | None  # where its document is. None if it registered itself.


def _is_loopback(uri: str) -> bool:
    parts = urlsplit(uri)
    return parts.scheme == "http" and parts.hostname in LOOPBACK


def may_return_to(uri: str) -> bool:
    """https, a program on this computer, or a program with an address of its own."""
    if not ADDRESS.fullmatch(uri):
        return False
    try:
        parts = urlsplit(uri)
        _ = parts.port  # raises if it is no number
    except ValueError:
        return False
    if "@" in parts.netloc:
        return False
    if parts.scheme == "https":
        return bool(parts.hostname)
    return _is_loopback(uri) or parts.scheme in PROGRAMS or "." in parts.scheme


def matches(known: str, asked: str) -> bool:
    """The same text. Only a program on this computer may use another port each time (RFC 8252)."""
    if known == asked:
        return True
    if not may_return_to(asked) or not (_is_loopback(known) and _is_loopback(asked)):
        return False
    a, b = urlsplit(known), urlsplit(asked)
    return (a.hostname, a.path, a.query) == (b.hostname, b.path, b.query)


def place_of(uri: str) -> str:
    """Where an app is sent back to, short enough to read."""
    parts = urlsplit(uri)
    if parts.scheme in ("https", "http"):
        return parts.hostname or ""
    return f"{parts.scheme}://"


def is_on_this_computer(uri: str) -> bool:
    return not uri.startswith("https://")


def clean_name(value: object) -> str:
    """One line without invisible characters, which could make a name look like another."""
    text = "".join(c for c in str(value or "") if c.isprintable())
    return " ".join(text.split())[:NAME_LENGTH] or "Unnamed app"


def unknown_app() -> AppError:
    return AppError(
        400,
        "connect_unknown_app",
        "This app is not known here. Remove AskMyStuff in the app and add it again.",
    )


# --- apps with a document about them ---

_documents: dict[str, tuple[float, Client]] = {}


def _is_document(client_id: str) -> bool:
    if not client_id.startswith("https://") or not ADDRESS.fullmatch(client_id):
        return False
    path = urlsplit(client_id).path
    return len(path) > 1 and not {".", ".."} & set(path.split("/"))


async def _from_document(client_id: str) -> Client:
    now = time.monotonic()
    known = _documents.get(client_id)
    if known and now - known[0] < CACHE_SECONDS:
        return known[1]
    try:
        about = await fetch_json(client_id)
    except AppError:
        message = "This app could not be looked up. Try again in a minute."
        raise AppError(502, "connect_lookup", message) from None
    # An app without a secret is all we offer. Some say so next to another way that they prefer.
    methods = {about.get("token_endpoint_auth_method", "none")}
    methods |= set(_texts(about.get("token_endpoint_auth_methods_supported")))
    uris = [u for u in _texts(about.get("redirect_uris")) if may_return_to(u)][:20]
    if about.get("client_id") != client_id or not uris or "none" not in methods:
        raise unknown_app()
    host = urlsplit(client_id).hostname
    client = Client(client_id, clean_name(about.get("client_name")), uris, host)
    if len(_documents) >= MAX_CACHED:
        _documents.clear()
    _documents[client_id] = (now, client)
    return client


def _texts(value: object) -> list[str]:
    return [v for v in value if isinstance(v, str)] if isinstance(value, list) else []


# --- apps that registered themselves ---


async def register(db: AsyncSession, name: object, redirect_uris: object) -> McpClient | None:
    """None if there is no address that we may send people to. Unfit ones are left out, and the app
    sees which are left."""
    uris = [u for u in _texts(redirect_uris) if len(u) <= MAX_REDIRECT and may_return_to(u)]
    uris = uris[:MAX_REDIRECTS]
    if not uris:
        return None
    await forget_unused(db)
    client = McpClient(id=f"ams_app_{new_token()}", name=clean_name(name), redirect_uris=uris)
    db.add(client)
    await db.commit()
    return client


async def forget_unused(db: AsyncSession) -> None:
    """Anyone can register an app, so what nobody uses must not stay. Does not commit."""
    now = dt.datetime.now(dt.UTC)
    connected = exists().where(McpConnection.client_id == McpClient.id)
    await db.execute(
        delete(McpClient).where(
            ~connected,
            or_(
                (McpClient.used_at.is_(None)) & (McpClient.created_at < now - UNUSED),
                McpClient.used_at < now - FORGOTTEN,
            ),
        )
    )


async def find(db: AsyncSession, client_id: str) -> Client:
    if _is_document(client_id):
        return await _from_document(client_id)
    row = await db.scalar(select(McpClient).where(McpClient.id == client_id))
    if not row:
        raise unknown_app()
    return Client(row.id, row.name, row.redirect_uris, None)


async def mark_used(db: AsyncSession, client_id: str) -> None:
    row = await db.scalar(select(McpClient).where(McpClient.id == client_id))
    if row:
        row.used_at = func.now()
