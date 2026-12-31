import uuid
from urllib.parse import quote

from fastapi import APIRouter, Response
from pydantic import BaseModel, Field
from sqlalchemy import Text, and_, cast, func, or_, select
from sqlalchemy.dialects.postgresql import JSONPATH, distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from app.agent.grounding import saved_citations, strip_markers
from app.api.chat_export import file_name, to_markdown
from app.api.deps import CurrentUser, Db
from app.api.projects import own_project
from app.core.errors import AppError, not_found
from app.db.models import Document, Feedback, MadeFile, Message, Thread

router = APIRouter(prefix="/threads", tags=["threads"])

TITLE_LENGTH = 60
MAX_FOUND = 30
TEXTS = '$[*] ? (@.type == "text").text'  # what people read, without tool calls
AROUND = 60  # characters shown on each side of a found word


class NewThread(BaseModel):
    title: str = Field(min_length=1, max_length=4000)
    document_ids: list[uuid.UUID] = []
    project_id: uuid.UUID | None = None


class ThreadChange(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=80)
    pinned: bool | None = None


def short_title(text: str) -> str:
    text = " ".join(text.split())
    if len(text) <= TITLE_LENGTH:
        return text
    return text[:TITLE_LENGTH].rsplit(" ", 1)[0].rstrip(",.;:") + "…"


def thread_out(thread: Thread) -> dict:
    return {
        "id": str(thread.id),
        "title": thread.title,
        "project_id": str(thread.project_id) if thread.project_id else None,
        "document_ids": [str(i) for i in thread.scope_document_ids],
        "pinned": thread.pinned,
        "updated_at": thread.updated_at.isoformat(),
    }


def message_out(message: Message, rating: str | None = None) -> dict:
    """The shape useChat expects. `data-answer` is the same part the live stream ends with."""
    parts = list(message.parts)
    if message.role == "assistant":
        parts.append({"type": "data-answer", "data": answer_data(message, rating)})
    return {"id": str(message.id), "role": message.role, "parts": parts}


def answer_data(message: Message, rating: str | None = None) -> dict:
    text = "".join(p["text"] for p in message.parts if p["type"] == "text")
    return {
        "messageId": str(message.id),
        "citations": saved_citations(text, message.citations),
        "model": message.model,
        "latencyMs": message.latency_ms,
        "rating": rating,
        "files": [part["data"] for part in message.parts if part["type"] == "data-file"],
    }


async def own_thread(
    db: AsyncSession, current: CurrentUser, thread_id: uuid.UUID, *, lock: bool = False
) -> Thread:
    thread = await db.get(Thread, thread_id, with_for_update=True if lock else None)
    if not thread or thread.workspace_id != current.workspace_id:
        raise not_found("Chat")
    return thread


async def own_document_ids(
    db: AsyncSession,
    current: CurrentUser,
    ids: list[uuid.UUID],
    project_id: uuid.UUID | None = None,
) -> list[uuid.UUID]:
    """Keep only the ids that belong to this workspace, and to the project if there is one."""
    if not ids:
        return []
    query = select(Document.id).where(
        Document.workspace_id == current.workspace_id, Document.id.in_(ids)
    )
    if project_id:
        query = query.where(Document.project_id == project_id)
    return list(await db.scalars(query))


async def chat_scope(db: AsyncSession, thread: Thread) -> list[uuid.UUID] | None:
    """The files this chat may use. A project chat can never reach past its project."""
    if thread.scope_document_ids:
        return list(thread.scope_document_ids)
    if thread.project_id:
        return list(
            await db.scalars(select(Document.id).where(Document.project_id == thread.project_id))
        )
    return None


@router.post("", status_code=201)
async def create_thread(body: NewThread, current: CurrentUser, db: Db) -> dict:
    if body.project_id:
        await own_project(db, current, body.project_id)
    thread = Thread(
        workspace_id=current.workspace_id,
        project_id=body.project_id,
        title=short_title(body.title) or "New chat",
        scope_document_ids=await own_document_ids(db, current, body.document_ids, body.project_id),
    )
    db.add(thread)
    await db.commit()
    await db.refresh(thread)
    return thread_out(thread)


@router.get("")
async def list_threads(current: CurrentUser, db: Db) -> list[dict]:
    rows = await db.scalars(
        select(Thread)
        .where(Thread.workspace_id == current.workspace_id)
        .order_by(Thread.pinned.desc(), Thread.updated_at.desc())
        .limit(100)
    )
    return [thread_out(t) for t in rows]


def _snippet(text: str, wanted: str) -> str | None:
    """The words around the first match, on one line."""
    text = " ".join(strip_markers(text).split())
    at = text.lower().find(wanted.lower())
    if at < 0:
        return None
    start, end = max(0, at - AROUND), at + len(wanted) + AROUND
    return ("…" if start else "") + text[start:end] + ("…" if end < len(text) else "")


@router.get("/search")
async def search_threads(current: CurrentUser, db: Db, q: str = "") -> list[dict]:
    """Chats whose title, questions or answers contain these words, the newest first."""
    wanted = " ".join(q.split())[:200]
    if not wanted:
        return []
    words = cast(func.jsonb_path_query_array(Message.parts, cast(TEXTS, JSONPATH)), Text)
    hit = words.icontains(wanted, autoescape=True)
    rows = await db.execute(
        select(Thread, Message)
        .ext(distinct_on(Thread.id))
        .outerjoin(Message, and_(Message.thread_id == Thread.id, hit))
        .where(
            Thread.workspace_id == current.workspace_id,
            or_(Thread.title.icontains(wanted, autoescape=True), Message.id.is_not(None)),
        )
        .order_by(Thread.id, Message.seq)
    )
    found = sorted(rows.all(), key=lambda row: row[0].updated_at, reverse=True)[:MAX_FOUND]
    return [
        thread_out(thread) | {"snippet": _snippet(_words(message), wanted) if message else None}
        for thread, message in found
    ]


def _words(message: Message) -> str:
    return " ".join(p["text"] for p in message.parts if p["type"] == "text")


@router.get("/{thread_id}/export")
async def export_thread(thread_id: uuid.UUID, current: CurrentUser, db: Db) -> Response:
    thread = await own_thread(db, current, thread_id)
    messages = await db.scalars(
        select(Message).where(Message.thread_id == thread_id).order_by(Message.seq)
    )
    return Response(
        to_markdown(thread, list(messages)),
        media_type="text/markdown",
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(file_name(thread.title))}"
        },
    )


@router.patch("/{thread_id}")
async def change_thread(
    thread_id: uuid.UUID, body: ThreadChange, current: CurrentUser, db: Db
) -> dict:
    """Rename a chat, pin it, or both."""
    thread = await own_thread(db, current, thread_id)
    if body.title is not None:
        title = " ".join(body.title.split())
        if not title:
            raise AppError(422, "empty_chat_name", "Give the chat a name.")
        thread.title = title
    if body.pinned is not None:
        thread.pinned = body.pinned
    await db.commit()
    return thread_out(thread)


@router.get("/{thread_id}")
async def get_thread(thread_id: uuid.UUID, current: CurrentUser, db: Db) -> dict:
    thread = await own_thread(db, current, thread_id)
    rows = await db.execute(
        select(Message, Feedback.rating)
        .outerjoin(Feedback, Feedback.message_id == Message.id)
        .where(Message.thread_id == thread_id)
        .order_by(Message.seq)
    )
    messages = [message_out(m, rating) for m, rating in rows]
    # Only the newest made files are kept. An older answer still names its own.
    kept = set(await db.scalars(select(MadeFile.id).where(MadeFile.thread_id == thread_id)))
    for message in messages:
        for part in message["parts"]:
            if part["type"] == "data-answer":
                part["data"]["files"] = [
                    file | {"gone": uuid.UUID(file["id"]) not in kept}
                    for file in part["data"]["files"]
                ]
    return thread_out(thread) | {"messages": messages}


@router.delete("/{thread_id}", status_code=204)
async def delete_thread(thread_id: uuid.UUID, current: CurrentUser, db: Db) -> None:
    await db.delete(await own_thread(db, current, thread_id))
    await db.commit()
