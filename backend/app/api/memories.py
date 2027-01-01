import uuid
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import delete, select

from app.api.deps import CurrentUser, Db
from app.core.errors import not_found
from app.core.ratelimit import check_rate
from app.db.models import Feedback, Memory, Message, Thread
from app.memory import notes, service
from app.rag.embed import get_embedder

router = APIRouter()


CHANGES_PER_MINUTE = 40  # each one may ask the AI for a vector


class MemoryText(BaseModel):
    # The service says how long each kind may be.
    content: str = Field(min_length=1, max_length=2000)


class NewMemory(MemoryText):
    kind: service.Kind = "about"


class FeedbackIn(BaseModel):
    message_id: uuid.UUID
    rating: Literal["up", "down"] | None  # None takes the rating back
    note: str | None = Field(default=None, max_length=1000)


def memory_out(row: Memory) -> dict:
    return {
        "id": str(row.id),
        "kind": row.kind,
        "content": row.content,
        "by_ai": row.by_ai,
        "updated_at": row.updated_at.isoformat(),
    }


async def _save(
    db: Db, user_id: uuid.UUID, text: str, kind: str, memory_id: uuid.UUID | None = None
) -> dict:
    check_rate(f"memory:{user_id}", CHANGES_PER_MINUTE)
    draft = await service.prepare(get_embedder(), text, kind)
    row, _ = await service.write(db, user_id, draft, kind, by_ai=False, memory_id=memory_id)
    await db.commit()
    await db.refresh(row)
    return memory_out(row)


@router.get("/memories", tags=["memory"])
async def list_memories(current: CurrentUser, db: Db) -> list[dict]:
    rows = await db.scalars(
        select(Memory).where(Memory.user_id == current.user.id).order_by(Memory.updated_at.desc())
    )
    return [memory_out(m) for m in rows]


@router.post("/memories", status_code=201, tags=["memory"])
async def add_memory(body: NewMemory, current: CurrentUser, db: Db) -> dict:
    return await _save(db, current.user.id, body.content, body.kind)


@router.patch("/memories/{memory_id}", tags=["memory"])
async def edit_memory(memory_id: uuid.UUID, body: MemoryText, current: CurrentUser, db: Db) -> dict:
    row = await service.own(db, current.user.id, memory_id)
    return await _save(db, current.user.id, body.content, row.kind, memory_id)


@router.delete("/memories/{memory_id}", status_code=204, tags=["memory"])
async def delete_memory(memory_id: uuid.UUID, current: CurrentUser, db: Db) -> None:
    await db.delete(await service.own(db, current.user.id, memory_id))
    await db.commit()


@router.delete("/memories", status_code=204, tags=["memory"])
async def delete_all_memories(current: CurrentUser, db: Db) -> None:
    await db.execute(delete(Memory).where(Memory.user_id == current.user.id))
    await db.commit()


@router.get("/messages/{message_id}/memory", tags=["memory"])
async def memory_changes(message_id: uuid.UUID, current: CurrentUser, db: Db) -> list[dict]:
    """What an answer did to memory. Waits for the note that is written after the answer."""
    workspace_id = current.workspace_id
    await notes.own_answer(db, workspace_id, message_id)
    await db.commit()  # the connection is free meanwhile
    await notes.written(message_id)
    return notes.changes_of(await notes.own_answer(db, workspace_id, message_id))


@router.post("/messages/{message_id}/memory/{index}/undo", tags=["memory"])
async def undo_memory_change(
    message_id: uuid.UUID, index: int, current: CurrentUser, db: Db
) -> list[dict]:
    user_id = current.user.id
    check_rate(f"memory:{user_id}", CHANGES_PER_MINUTE)
    message = await notes.own_answer(db, current.workspace_id, message_id)
    return await notes.undo(db, get_embedder(), user_id, message, index)


@router.post("/feedback", status_code=204, tags=["feedback"])
async def give_feedback(body: FeedbackIn, current: CurrentUser, db: Db) -> None:
    owned = await db.scalar(
        select(Message.id)
        .join(Thread, Thread.id == Message.thread_id)
        .where(
            Message.id == body.message_id,
            Message.role == "assistant",
            Thread.workspace_id == current.workspace_id,
        )
    )
    if not owned:
        raise not_found("Message")
    if body.rating is None:
        await db.execute(delete(Feedback).where(Feedback.message_id == owned))
    else:
        await db.merge(Feedback(message_id=owned, rating=body.rating, note=body.note))
    await db.commit()
