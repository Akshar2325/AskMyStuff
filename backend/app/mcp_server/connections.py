"""Who may read someone's files over MCP: connected apps with their tokens, and keys.

Only hashes are stored. A connection is one row, and every request looks it up, so deleting the row
ends the access at once. The tokens and keys here open the MCP address and nothing else, and a
session of the website does not open it.
"""

import base64
import datetime as dt
import hashlib
import secrets
import uuid
from dataclasses import dataclass

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import Current
from app.core.config import get_settings
from app.core.errors import AppError, not_found
from app.core.logging import event
from app.core.security import hash_token, new_token
from app.db.models import McpCode, McpConnection, McpToken, User, Workspace
from app.mcp_server.clients import Client, forget_unused, mark_used, place_of
from app.two_step import service as two_step

# What a connection may do. The first one is always given: without it there is nothing to connect.
FILES, CHATS, ASK = "files:read", "chats:read", "ask"
SCOPES = (FILES, CHATS, ASK)

CODE_LIFE = dt.timedelta(minutes=2)
ACCESS_LIFE = dt.timedelta(hours=1)
REFRESH_LIFE = dt.timedelta(days=60)  # from its last use
# An app whose answer got lost asks again with the token it still has. The API may have been waking
# up from sleep, which takes a minute.
GRACE = dt.timedelta(minutes=2)
MAX_KEYS = 10
MAX_APPS = 30
USED_EVERY = dt.timedelta(minutes=1)  # how exact "last used" is

# Told apart by how they begin, also by programs that look for keys in public code.
KEY, ACCESS, REFRESH, CODE = "ams_key_", "ams_access_", "ams_refresh_", "ams_code_"


def server_url() -> str:
    """The address people add to their app, and the only thing our tokens are good for."""
    return f"{get_settings().web_url}/mcp"


def _now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


@dataclass
class Access:
    """One request that was let in."""

    current: Current
    connection_id: uuid.UUID
    scopes: frozenset[str]


class OAuthError(Exception):
    """In the form RFC 6749 asks for, because programs read it and not people."""

    def __init__(self, code: str, description: str, status: int = 400):
        super().__init__(description)
        self.code, self.description, self.status = code, description, status


def _spent(what: str = "This code") -> OAuthError:
    return OAuthError("invalid_grant", f"{what} is not valid anymore. Connect again.")


# --- letting requests in ---


async def open_access(db: AsyncSession, token: str) -> Access | None:
    query = (
        select(McpConnection, User, Workspace.id)
        .join(User, User.id == McpConnection.user_id)
        .join(Workspace, Workspace.owner_id == User.id)
        # An account that waits for its email check gets nothing.
        .where(User.email_check_due.is_(False))
    )
    if token.startswith(ACCESS):
        query = query.join(McpToken, McpToken.connection_id == McpConnection.id).where(
            McpToken.token_hash == hash_token(token),
            McpToken.kind == "access",
            McpToken.expires_at > func.now(),
        )
    elif token.startswith(KEY):
        query = query.where(
            McpConnection.secret_hash == hash_token(token),
            McpConnection.kind == "key",
            or_(McpConnection.expires_at.is_(None), McpConnection.expires_at > func.now()),
        )
    else:
        return None
    row = (await db.execute(query)).first()
    if not row:
        return None
    connection, user, workspace_id = row
    if not connection.last_used_at or connection.last_used_at < _now() - USED_EVERY:
        await db.execute(
            update(McpConnection)
            .where(McpConnection.id == connection.id)
            .values(last_used_at=func.now())
        )
        await db.commit()
    return Access(
        Current(user, workspace_id, token_hash=""), connection.id, frozenset(connection.scopes)
    )


# --- apps ---


async def allow(
    db: AsyncSession,
    user: User,
    client: Client,
    redirect_uri: str,
    challenge: str,
    scopes: list[str],
) -> str:
    """The person said yes. Returns the code that the app exchanges for its tokens."""
    await _tidy(db)
    if await _count(db, user.id, "app") >= MAX_APPS:
        raise AppError(
            409,
            "connect_too_many",
            f"You can connect {MAX_APPS} apps. Disconnect one in Settings first.",
            values={"limit": MAX_APPS},
        )
    code = CODE + new_token()
    db.add(
        McpCode(
            code_hash=hash_token(code),
            user_id=user.id,
            client_id=client.id,
            client_name=client.name,
            place=place_of(redirect_uri),
            redirect_uri=redirect_uri,
            challenge=challenge,
            scopes=scopes,
            expires_at=_now() + CODE_LIFE,
        )
    )
    await mark_used(db, client.id)
    await db.commit()
    return code


async def exchange_code(
    db: AsyncSession, code: str, client_id: str, redirect_uri: str | None, verifier: str
) -> dict:
    row = await db.scalar(
        select(McpCode).where(McpCode.code_hash == hash_token(code)).with_for_update()
    )
    if row is None:
        raise _spent()
    if row.connection_id:
        # Two programs have this code, and one of them stole it.
        await end(db, row.connection_id)
        await db.commit()
        event("mcp code used twice")
        raise _spent()
    proves = secrets.compare_digest(_challenge_of(verifier), row.challenge)
    # RFC 6749 wants the address repeated here, OAuth 2.1 does not. If it is there, it must fit.
    returns = redirect_uri is None or redirect_uri == row.redirect_uri
    if row.expires_at < _now() or row.client_id != client_id or not returns or not proves:
        await db.delete(row)
        await db.commit()
        raise _spent()
    family = new_token()
    connection = McpConnection(
        id=uuid.uuid4(),
        user_id=row.user_id,
        kind="app",
        name=row.client_name,
        client_id=client_id,
        place=row.place,
        scopes=row.scopes,
        secret_hash=hash_token(family),
    )
    db.add(connection)
    await db.flush()
    row.connection_id = connection.id
    answer = _new_tokens(db, connection, family)
    user = await db.get_one(User, row.user_id)
    await two_step.save(db, user, "app_connected")
    return answer


def _challenge_of(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def _new_tokens(db: AsyncSession, connection: McpConnection, family: str) -> dict:
    access, refresh = ACCESS + new_token(), f"{REFRESH}{family}.{new_token()}"
    now = _now()
    connection.expires_at = now + REFRESH_LIFE
    for token, kind, life in (
        (access, "access", ACCESS_LIFE),
        (refresh, "refresh", REFRESH_LIFE),
    ):
        db.add(
            McpToken(
                token_hash=hash_token(token),
                connection_id=connection.id,
                kind=kind,
                expires_at=now + life,
            )
        )
    return {
        "access_token": access,
        "token_type": "Bearer",
        "expires_in": int(ACCESS_LIFE.total_seconds()),
        "refresh_token": refresh,
        "scope": " ".join(connection.scopes),
    }


def _family_of(refresh: str) -> str:
    return refresh.removeprefix(REFRESH).partition(".")[0]


async def refresh_tokens(db: AsyncSession, refresh: str, client_id: str) -> dict:
    """New tokens for an old one, which then ends. If it comes back later, someone copied it, and
    nobody can tell which of the two is the app. So the connection ends."""
    connection = await db.scalar(
        select(McpConnection)
        .where(
            McpConnection.secret_hash == hash_token(_family_of(refresh)),
            McpConnection.kind == "app",
        )
        .with_for_update()
    )
    if connection is None or connection.client_id != client_id:
        raise _spent("This connection")
    now = _now()
    token = await db.get(McpToken, hash_token(refresh))
    reused = token is None or (token.used_at is not None and token.used_at < now - GRACE)
    if reused or token.expires_at < now:
        await end(db, connection.id)
        await db.commit()
        event("mcp connection ended", reused=reused)
        raise _spent("This connection")
    token.used_at = token.used_at or now
    # The used ones go once nobody may send them again: a missing one counts as copied, too.
    await db.execute(
        delete(McpToken).where(
            McpToken.connection_id == connection.id,
            or_(McpToken.expires_at < now, McpToken.used_at < now - GRACE),
        )
    )
    answer = _new_tokens(db, connection, _family_of(refresh))
    await db.commit()
    return answer


async def revoke(db: AsyncSession, token: str) -> None:
    """The app itself, or whoever holds a key, ends the connection."""
    mine = select(McpToken.connection_id).where(McpToken.token_hash == hash_token(token))
    secret = _family_of(token) if token.startswith(REFRESH) else token
    await db.execute(
        delete(McpConnection).where(
            or_(McpConnection.id.in_(mine), McpConnection.secret_hash == hash_token(secret))
        )
    )
    await db.commit()


# --- keys ---


async def make_key(
    db: AsyncSession, user: User, name: str, scopes: list[str], days: int | None
) -> tuple[McpConnection, str]:
    """The key itself is in this answer only."""
    # One at a time for each person, so many at once cannot pass the limit.
    await db.execute(select(User.id).where(User.id == user.id).with_for_update(key_share=True))
    await _tidy(db)
    if await _count(db, user.id, "key") >= MAX_KEYS:
        raise AppError(
            409,
            "too_many_keys",
            f"You can have {MAX_KEYS} keys. Delete one first.",
            values={"limit": MAX_KEYS},
        )
    key = KEY + new_token()
    connection = McpConnection(
        user_id=user.id,
        kind="key",
        name=name,
        scopes=scopes,
        secret_hash=hash_token(key),
        hint=key[-4:],
        expires_at=_now() + dt.timedelta(days=days) if days else None,
    )
    db.add(connection)
    await two_step.save(db, user, "key_made")
    await db.refresh(connection)
    return connection, key


# --- seeing and ending them ---


async def of_user(db: AsyncSession, user_id: uuid.UUID) -> list[McpConnection]:
    """Also keys that have run out, so people see why something stopped working."""
    rows = await db.scalars(
        select(McpConnection)
        .where(
            McpConnection.user_id == user_id,
            or_(McpConnection.kind == "key", McpConnection.expires_at > func.now()),
        )
        .order_by(McpConnection.created_at.desc())
    )
    return list(rows)


async def disconnect(db: AsyncSession, user_id: uuid.UUID, connection_id: uuid.UUID) -> None:
    connection = await db.get(McpConnection, connection_id)
    if not connection or connection.user_id != user_id:
        raise not_found("Connection")
    await end(db, connection_id)
    await db.commit()


async def end(db: AsyncSession, connection_id: uuid.UUID) -> None:
    """Its tokens go with it. Does not commit."""
    await db.execute(delete(McpConnection).where(McpConnection.id == connection_id))


async def end_all(db: AsyncSession, user_id: uuid.UUID) -> None:
    """Also what is on its way: a code that was given out and not exchanged. Does not commit."""
    for table in (McpConnection, McpCode):
        await db.execute(delete(table).where(table.user_id == user_id))


async def _count(db: AsyncSession, user_id: uuid.UUID, kind: str) -> int:
    count = select(func.count()).select_from(McpConnection)
    mine = count.where(McpConnection.user_id == user_id, McpConnection.kind == kind)
    return await db.scalar(mine) or 0


async def _tidy(db: AsyncSession) -> None:
    """Clears what has run out, for everyone. Does not commit."""
    await db.execute(delete(McpCode).where(McpCode.expires_at < func.now()))
    await db.execute(
        delete(McpConnection).where(
            McpConnection.kind == "app", McpConnection.expires_at < func.now()
        )
    )
    await forget_unused(db)
