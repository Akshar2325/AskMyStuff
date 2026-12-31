"""Connected apps and keys, for the person they belong to."""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, StringConstraints

from app.api.deps import CurrentUser, Db
from app.api.security import ProvenUser
from app.core.ratelimit import check_rate
from app.db.models import McpConnection
from app.mcp_server import connections
from app.mcp_server.connections import FILES, SCOPES

router = APIRouter(prefix="/connections", tags=["mcp"])

KEYS_PER_HOUR = 20  # each one sends an email


class NewKey(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    days: Literal[30, 90, 365] | None
    scopes: list[Literal["files:read", "chats:read", "ask"]]


def connection_out(connection: McpConnection) -> dict:
    return {
        "id": str(connection.id),
        "kind": connection.kind,
        "name": connection.name,
        "place": connection.place,
        "scopes": connection.scopes,
        "hint": connection.hint,
        "created_at": connection.created_at.isoformat(),
        "last_used_at": connection.last_used_at and connection.last_used_at.isoformat(),
        # An app stays connected as long as it is used, so only the end of a key means something.
        "expires_at": connection.expires_at.isoformat()
        if connection.kind == "key" and connection.expires_at
        else None,
    }


@router.get("")
async def list_connections(current: CurrentUser, db: Db) -> dict:
    found = await connections.of_user(db, current.user.id)
    return {
        "url": connections.server_url(),
        "max_keys": connections.MAX_KEYS,
        "connections": [connection_out(c) for c in found],
    }


@router.post("/keys", status_code=201)
async def make_key(body: NewKey, current: ProvenUser, db: Db) -> dict:
    """The only answer with the key in it."""
    check_rate(f"mcp-keys:{current.user.id}", KEYS_PER_HOUR, seconds=3600)
    scopes = [s for s in SCOPES if s in {FILES, *body.scopes}]
    connection, key = await connections.make_key(db, current.user, body.name, scopes, body.days)
    return {"connection": connection_out(connection), "key": key}


@router.delete("/{connection_id}", status_code=204)
async def disconnect(connection_id: uuid.UUID, current: CurrentUser, db: Db) -> None:
    await connections.disconnect(db, current.user.id, connection_id)


@router.delete("", status_code=204)
async def disconnect_all(current: CurrentUser, db: Db) -> None:
    await connections.end_all(db, current.user.id)
    await db.commit()
