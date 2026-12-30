import uuid

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import CurrentUser, Db
from app.api.projects import own_project
from app.core.errors import not_found
from app.db.models import Document, Feedback, Message, Thread

router = APIRouter(prefix="/threads", tags=["threads"])

TITLE_LENGTH = 60


class NewThread(BaseModel):
    title: str = Field(min_length=1, max_length=4000)
    document_ids: list[uuid.UUID] = []
    project_id: uuid.UUID | None = None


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
        "updated_at": thread.updated_at.isoformat(),
    }


def message_out(message: Message, rating: str | None = None) -> dict:
    """The shape useChat expects. `data-answer` is the same part the live stream ends with."""
    parts = list(message.parts)
    if message.role == "assistant":
        parts.append({"type": "data-answer", "data": answer_data(message, rating)})
    return {"id": str(message.id), "role": message.role, "parts": parts}


def answer_data(message: Message, rating: str | None = None) -> dict:
    return {
        "messageId": str(message.id),
        "citations": message.citations,
        "model": message.model,
        "latencyMs": message.latency_ms,
        "rating": rating,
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
        .order_by(Thread.updated_at.desc())
        .limit(100)
    )
    return [thread_out(t) for t in rows]


@router.get("/{thread_id}")
async def get_thread(thread_id: uuid.UUID, current: CurrentUser, db: Db) -> dict:
    thread = await own_thread(db, current, thread_id)
    rows = await db.execute(
        select(Message, Feedback.rating)
        .outerjoin(Feedback, Feedback.message_id == Message.id)
        .where(Message.thread_id == thread_id)
        .order_by(Message.seq)
    )
    return thread_out(thread) | {"messages": [message_out(m, rating) for m, rating in rows]}


@router.delete("/{thread_id}", status_code=204)
async def delete_thread(thread_id: uuid.UUID, current: CurrentUser, db: Db) -> None:
    await db.delete(await own_thread(db, current, thread_id))
    await db.commit()
