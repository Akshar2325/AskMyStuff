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
from sqlalchemy import column, delete, func, or_, select, true
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from app.agent.grounding import MARKER, saved_citations
from app.api.chat import is_running, message_text
from app.api.deps import CurrentUser, Db, limit_visitor
from app.api.documents import own_document
from app.api.threads import own_thread
from app.core.config import get_settings
from app.core.errors import AppError, not_found
from app.core.ratelimit import check_rate
from app.core.security import new_token
from app.db.models import Message, Share, Thread

router = APIRouter(tags=["sharing"])

CHANGES_PER_MINUTE = 20
VISITS_PER_MINUTE = 60
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")  # what new_token() makes: 256 random bits


def share_url(share: Share) -> str:
    return f"{get_settings().web_url}/share/{share.token}"


def share_out(share: Share) -> dict:
    return {
        "thread_id": str(share.thread_id),
        "title": share.title,
        "url": share_url(share),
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
    return share_out(share) | {"outdated": now != (share.title, share.messages)}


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
    return share_out(share) | {"outdated": False}


@router.delete("/threads/{thread_id}/share", status_code=204)
async def turn_off_share(thread_id: uuid.UUID, current: CurrentUser, db: Db) -> None:
    await own_thread(db, current, thread_id)
    await db.execute(delete(Share).where(Share.thread_id == thread_id))
    await db.commit()


@router.get("/shares")
async def list_shares(current: CurrentUser, db: Db) -> list[dict]:
    rows = await db.scalars(
        select(Share)
        .join(Thread, Thread.id == Share.thread_id)
        .where(Thread.workspace_id == current.workspace_id)
        .order_by(Share.updated_at.desc())
        .options(defer(Share.messages))
    )
    return [share_out(share) for share in rows]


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
    # Kept nowhere, or a page could outlive its link.
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Robots-Tag"] = "noindex, nofollow, noarchive"
    return {
        "title": share.title,
        "shared_at": share.updated_at.isoformat(),
        "messages": share.messages,
    }
