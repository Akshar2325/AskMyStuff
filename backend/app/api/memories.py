import uuid
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import delete, select

from app.api.deps import CurrentUser, Db
from app.core.errors import not_found
from app.db.models import Feedback, Memory, Message, Thread
from app.memory import service
from app.rag.embed import get_embedder

router = APIRouter()


class MemoryText(BaseModel):
    content: str = Field(min_length=1, max_length=service.MAX_LENGTH)


class FeedbackIn(BaseModel):
    message_id: uuid.UUID
    rating: Literal["up", "down"] | None  # None takes the rating back
    note: str | None = Field(default=None, max_length=1000)


def memory_out(row: Memory) -> dict:
    return {"id": str(row.id), "content": row.content, "updated_at": row.updated_at.isoformat()}


@router.get("/memories", tags=["memory"])
async def list_memories(current: CurrentUser, db: Db) -> list[dict]:
    rows = await db.scalars(
        select(Memory).where(Memory.user_id == current.user.id).order_by(Memory.updated_at.desc())
    )
    return [memory_out(m) for m in rows]


@router.post("/memories", status_code=201, tags=["memory"])
async def add_memory(body: MemoryText, current: CurrentUser, db: Db) -> dict:
    return memory_out(await service.save(db, get_embedder(), current.user.id, body.content))


@router.patch("/memories/{memory_id}", tags=["memory"])
async def edit_memory(memory_id: uuid.UUID, body: MemoryText, current: CurrentUser, db: Db) -> dict:
    row = await service.save(db, get_embedder(), current.user.id, body.content, memory_id=memory_id)
    return memory_out(row)


@router.delete("/memories/{memory_id}", status_code=204, tags=["memory"])
async def delete_memory(memory_id: uuid.UUID, current: CurrentUser, db: Db) -> None:
    await service.delete(db, current.user.id, memory_id)


@router.delete("/memories", status_code=204, tags=["memory"])
async def delete_all_memories(current: CurrentUser, db: Db) -> None:
    await db.execute(delete(Memory).where(Memory.user_id == current.user.id))
    await db.commit()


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
