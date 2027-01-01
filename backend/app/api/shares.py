"""A chat shared by link: a copy that anyone with the link can read until its owner turns it off.

This is the one place where someone reaches the data of another person. So the copy is put together
from the few things that may be seen. It is never a message with some things taken out, because what
is added to a message later would then be public without anyone having decided it.
"""

import datetime as dt
import itertools
import re
import uuid

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import column, delete, func, or_, select, true
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from app import storage
from app.agent.grounding import MARKER, saved_citations
from app.api.chat import is_running, message_text
from app.api.deps import CurrentUser, Db, limit_visitor
from app.api.documents import own_document
from app.api.own_domain import look_out
from app.api.threads import own_thread
from app.core.config import get_settings
from app.core.errors import AppError, not_found
from app.core.ratelimit import check_rate
from app.core.security import new_token
from app.db.models import (
    Message,
    OwnDomain,
    Share,
    ShareLook,
    ShareName,
    Thread,
    Workspace,
)
from app.domains import pictures, service
from app.domains.names import clean_short_name

router = APIRouter(tags=["sharing"])

CHANGES_PER_MINUTE = 20
VISITS_PER_MINUTE = 60
PICTURES_PER_MINUTE = 120
# All visitors of such a domain come from the addresses of Custom Domain API, so they share this.
VISITS_ON_DOMAIN = 240
VISITS_ON_DOMAINS = 1200
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")  # what new_token() makes: 256 random bits


class ShortName(BaseModel):
    name: str | None = Field(max_length=100)


def share_url(share: Share) -> str:
    return f"{get_settings().web_url}/share/{share.token}"


def _on_domain(share: Share, domain: OwnDomain | None, short_name: str | None) -> dict | None:
    """The other address of this link, while the domain of its owner works."""
    if not get_settings().own_domains or not domain or domain.status != "working":
        return None
    path = short_name or f"share/{share.token}"
    return {"host": domain.name, "url": f"https://{domain.name}/{path}", "name": short_name}


async def _share_out(db: AsyncSession, current: CurrentUser, share: Share) -> dict:
    domain = await service.of_user(db, current.user.id)
    short = await db.get(ShareName, share.thread_id) if domain else None
    # A name from a domain they had before may still be there, until the provider has let go of it.
    named = short and short.domain_id == domain.id
    return share_out(share, domain, short.name if named else None)


def share_out(share: Share, domain: OwnDomain | None, short_name: str | None) -> dict:
    return {
        "thread_id": str(share.thread_id),
        "title": share.title,
        "url": share_url(share),
        "own": _on_domain(share, domain, short_name),
        "created_at": share.created_at.isoformat(),
        "updated_at": share.updated_at.isoformat(),
    }


def _source(citation: dict) -> dict:
    """What it takes to trust an answer. No ids, and nothing else of the passage or the file."""
    return {
        "number": citation["number"],
        "document_name": citation["document_name"],
        "page_start": citation["page_start"],
        "page_end": citation["page_end"],
        "section": citation["section"].split(" > ")[-1] if citation["section"] else None,
        "quotes": citation["quotes"],
        "weak": citation.get("weak", False),  # older answers were never checked for it
    }


def _answer(message: Message) -> dict:
    numbers = {citation["id"]: citation["number"] for citation in message.citations}

    def by_number(match: re.Match[str]) -> str:
        found = [f"S{numbers[i]}" for i in re.findall(r"S\d+", match[1]) if i in numbers]
        return f" [{', '.join(found)}]" if found else ""

    text = message_text(message)
    return {
        "role": "assistant",
        "text": MARKER.sub(by_number, text),
        "sources": [_source(citation) for citation in saved_citations(text, message.citations)],
    }


async def _copy(db: AsyncSession, thread_id: uuid.UUID) -> list[dict]:
    """Questions with their answers. A question without a finished answer is left out as well."""
    messages = await db.scalars(
        select(Message).where(Message.thread_id == thread_id).order_by(Message.seq)
    )
    copy = []
    for question, answer in itertools.pairwise(messages):
        failed = any(part["type"] == "data-failed" for part in answer.parts)
        if question.role == "user" and answer.role == "assistant" and not failed:
            copy += [{"role": "user", "text": message_text(question)}, _answer(answer)]
    return copy


# --- for the owner


@router.get("/threads/{thread_id}/share")
async def get_share(thread_id: uuid.UUID, current: CurrentUser, db: Db) -> dict | None:
    """The link of this chat, and if the chat has changed since. Null when it is not shared."""
    thread = await own_thread(db, current, thread_id)
    share = await db.get(Share, thread_id)
    if not share:
        return None
    now = (thread.title, await _copy(db, thread_id))
    outdated = now != (share.title, share.messages)
    return await _share_out(db, current, share) | {"outdated": outdated}


@router.put("/threads/{thread_id}/share")
async def share_thread(thread_id: uuid.UUID, current: CurrentUser, db: Db) -> dict:
    """Make the link, or put the chat as it is now behind the link it already has."""
    check_rate(f"share:{current.user.id}", CHANGES_PER_MINUTE)
    # The lock keeps a new question out, and makes two clicks at once end in one link.
    thread = await own_thread(db, current, thread_id, lock=True)
    if is_running(thread_id):
        raise AppError(409, "share_too_early", "Wait until the answer is finished, then share it.")
    messages = await _copy(db, thread_id)
    if not messages:
        raise AppError(409, "nothing_to_share", "This chat has no finished answer to share yet.")
    share = await db.get(Share, thread_id)
    now = dt.datetime.now(dt.UTC)
    if not share:
        share = Share(thread_id=thread_id, token=new_token(), created_at=now)
        db.add(share)
    share.title, share.messages, share.updated_at = thread.title, messages, now
    await db.commit()
    return await _share_out(db, current, share) | {"outdated": False}


@router.put("/threads/{thread_id}/share/name")
async def name_share(
    thread_id: uuid.UUID, body: ShortName, current: CurrentUser, db: Db
) -> dict | None:
    """A short name on the owner's domain, or none any more. The long link goes on working."""
    check_rate(f"share:{current.user.id}", CHANGES_PER_MINUTE)
    await own_thread(db, current, thread_id)
    name = clean_short_name(body.name) if body.name and body.name.strip() else None
    if not await db.get(Share, thread_id):
        raise not_found("Shared chat")
    # The lock makes two chats that want the same name wait for each other.
    domain = await db.scalar(
        select(OwnDomain).where(OwnDomain.user_id == current.user.id).with_for_update()
    )
    if not get_settings().own_domains or not domain or domain.status != "working":
        raise AppError(409, "domain_not_working", "Your domain has to work first. See Settings.")
    if name:
        same = (ShareName.domain_id == domain.id) & (ShareName.name == name)
        user = await db.scalar(select(ShareName.thread_id).where(same))
        if user and user != thread_id:
            raise AppError(409, "short_name_taken", "Another chat of yours has this name.")
        await db.merge(ShareName(thread_id=thread_id, domain_id=domain.id, name=name))
    else:
        await db.execute(delete(ShareName).where(ShareName.thread_id == thread_id))
    await db.commit()
    return await get_share(thread_id, current, db)


@router.delete("/threads/{thread_id}/share", status_code=204)
async def turn_off_share(thread_id: uuid.UUID, current: CurrentUser, db: Db) -> None:
    await own_thread(db, current, thread_id)
    await db.execute(delete(Share).where(Share.thread_id == thread_id))
    await db.commit()


@router.get("/shares")
async def list_shares(current: CurrentUser, db: Db) -> list[dict]:
    domain = await service.of_user(db, current.user.id)
    rows = await db.execute(
        select(Share, ShareName.name)
        .join(Thread, Thread.id == Share.thread_id)
        .outerjoin(
            ShareName,
            (ShareName.thread_id == Share.thread_id)
            & (ShareName.domain_id == (domain.id if domain else None)),
        )
        .where(Thread.workspace_id == current.workspace_id)
        .order_by(Share.updated_at.desc())
        .options(defer(Share.messages))
    )
    return [share_out(share, domain, name) for share, name in rows]


@router.delete("/shares", status_code=204)
async def turn_off_all_shares(current: CurrentUser, db: Db) -> None:
    own = select(Thread.id).where(Thread.workspace_id == current.workspace_id)
    await db.execute(delete(Share).where(Share.thread_id.in_(own)))
    await db.commit()


@router.get("/documents/{document_id}/links")
async def count_links(document_id: uuid.UUID, current: CurrentUser, db: Db) -> dict:
    """How many links quote this file. Their copies keep the lines when the file is deleted."""
    document = await own_document(db, current, document_id)
    own = Thread.workspace_id == current.workspace_id
    citation = func.jsonb_array_elements(Message.citations).table_valued(column("value", JSONB))
    # A copy knows a file only by its name, and by the one it had when the answer was written.
    old_names = await db.scalars(
        select(citation.c.value["document_name"].astext)
        .distinct()
        .select_from(Share)
        .join(Thread, Thread.id == Share.thread_id)
        .join(Message, Message.thread_id == Thread.id)
        .join(citation, true())
        .where(own, citation.c.value["document_id"].astext == str(document_id))
    )
    quoted = [
        Share.messages.contains([{"sources": [{"document_name": name}]}])
        for name in {document.name, *old_names}
    ]
    count = await db.scalar(
        select(func.count())
        .select_from(Share)
        .join(Thread, Thread.id == Share.thread_id)
        .where(own, or_(*quoted))
    )
    return {"count": count}


# --- for everyone with the link


@router.get("/shares/{token}")
async def read_share(token: str, request: Request, response: Response, db: Db) -> dict:
    """No session is needed. A link that never was and one that was turned off look the same."""
    limit_visitor(request, "shared", VISITS_PER_MINUTE)
    share = None
    if TOKEN.fullmatch(token):
        share = await db.scalar(select(Share).where(Share.token == token))
    if not share:
        raise not_found("Shared chat")
    return _page(share, response)


@router.get("/shares/at/{host}/{address}")
async def read_share_on_domain(
    host: str, address: str, request: Request, response: Response, db: Db
) -> dict:
    """The same copy on the domain of its owner, by its token or its short name, with the look they
    chose.

    The host is only what someone says. A wrong one gains nothing: it can only make less visible,
    because the chat must belong to the person whose domain it is, and that domain must work.
    """
    limit_visitor(request, "shared-on-domains", VISITS_ON_DOMAINS)
    limit_visitor(request, f"shared-on:{host.lower()[:253]}", VISITS_ON_DOMAIN)
    if not get_settings().own_domains:
        raise not_found("Shared chat")
    by_token = bool(TOKEN.fullmatch(address))
    found = await db.execute(
        select(Share, ShareLook)
        .join(Thread, Thread.id == Share.thread_id)
        .join(Workspace, Workspace.id == Thread.workspace_id)
        .join(OwnDomain, OwnDomain.user_id == Workspace.owner_id)
        .outerjoin(ShareLook, ShareLook.user_id == OwnDomain.user_id)
        .outerjoin(
            ShareName,
            (ShareName.thread_id == Share.thread_id) & (ShareName.domain_id == OwnDomain.id),
        )
        .where(OwnDomain.name == host.lower(), OwnDomain.status == "working")
        .where(Share.token == address if by_token else ShareName.name == address.lower())
    )
    if not (row := found.first()):
        raise not_found("Shared chat")
    share, look = row
    return _page(share, response) | {"look": look_out(look)}


def _page(share: Share, response: Response) -> dict:
    # Kept nowhere, or a page could outlive its link.
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Robots-Tag"] = "noindex, nofollow, noarchive"
    return {
        "title": share.title,
        "shared_at": share.updated_at.isoformat(),
        "messages": share.messages,
    }


@router.get("/shares/pictures/{file}")
async def read_picture(file: str, request: Request, db: Db) -> Response:
    """The logo or the preview picture someone chose for their shared chats."""
    limit_visitor(request, "shared-picture", PICTURES_PER_MINUTE)
    token, _, ending = file.partition(".")
    kind = next((kind for kind, end in pictures.ENDING.items() if end == ending), None)
    known = None
    if kind and TOKEN.fullmatch(token):
        known = await db.scalar(select(ShareLook.user_id).where(getattr(ShareLook, kind) == token))
    if not known:
        raise not_found("Picture")
    await db.close()
    try:
        data = await storage.load(pictures.key(token, kind))
    except FileNotFoundError:
        raise not_found("Picture") from None
    return Response(
        data,
        media_type=pictures.MEDIA[ending],
        headers={
            # A new picture has a new address. An hour, so that a deleted one is gone soon.
            "Cache-Control": "public, max-age=3600",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "X-Content-Type-Options": "nosniff",
            "X-Robots-Tag": "noindex",
        },
    )
