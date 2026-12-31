"""Lasting facts and preferences about a user."""

import re
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agent.models import ask_utility
from app.core.errors import AppError, not_found
from app.db.models import Memory
from app.rag.embed import Embedder

MAX_LENGTH = 300
MAX_MEMORIES = 100
IN_PROMPT = 8
# Closer than this counts as the same memory, so the old one is updated.
SAME_DISTANCE = 0.12

_SECRET = re.compile(
    r"\b(password|passcode|pin code|api[ _-]?key|secret|token|credit card|card number|cvv|"
    r"social security|ssn|aadhaar|passport)\b|\b\d[\d -]{10,}\d\b|\bsk-\w{8,}",
    re.I,
)
_STATED = re.compile(
    r"^\s*(?:i (?:prefer|like|always|never)\b|i(?:'m| am) an?\b|my name is\b|call me\b"
    r"|(?:always|from now on,?) (?:answer|reply|write|use)\b)",
    re.I,
)


async def save(
    db: AsyncSession,
    embedder: Embedder,
    user_id: uuid.UUID,
    text: str,
    source_message_id: uuid.UUID | None = None,
    memory_id: uuid.UUID | None = None,
) -> Memory:
    """Add a memory, or update the given one or one that says nearly the same thing."""
    text = " ".join(text.split())[:MAX_LENGTH]
    if not text:
        raise AppError(422, "empty_memory", "Write something to remember.")
    if _SECRET.search(text):
        raise AppError(
            422, "sensitive", "Passwords, keys, card numbers and ID numbers are never saved."
        )
    vector = await embedder.embed_query(text)
    if memory_id:
        row = await _own(db, user_id, memory_id)
    else:
        row = await db.scalar(
            select(Memory)
            .where(
                Memory.user_id == user_id,
                Memory.embed_model == embedder.model,
                Memory.embedding.cosine_distance(vector) < SAME_DISTANCE,
            )
            .order_by(Memory.embedding.cosine_distance(vector))
            .limit(1)
        )
    if row is None:
        count = await db.scalar(
            select(func.count()).select_from(Memory).where(Memory.user_id == user_id)
        )
        if count >= MAX_MEMORIES:
            raise AppError(409, "memory_full", "Memory is full. Delete something first.")
        row = Memory(user_id=user_id, source_message_id=source_message_id)
        db.add(row)
    row.content = text
    row.embedding = vector
    row.embed_model = embedder.model
    row.updated_at = func.now()
    await db.commit()
    await db.refresh(row)
    return row


async def _own(db: AsyncSession, user_id: uuid.UUID, memory_id: uuid.UUID) -> Memory:
    row = await db.get(Memory, memory_id)
    if not row or row.user_id != user_id:
        raise not_found("Memory")
    return row


async def delete(db: AsyncSession, user_id: uuid.UUID, memory_id: uuid.UUID) -> None:
    await db.delete(await _own(db, user_id, memory_id))
    await db.commit()


async def relevant(
    db: AsyncSession, embedder: Embedder, user_id: uuid.UUID, question: str
) -> dict[str, tuple[uuid.UUID, str]]:
    """The few memories closest to the question, keyed M1, M2 and so on for the model."""
    vector = await embedder.embed_query(question)
    rows = await db.scalars(
        select(Memory)
        .where(Memory.user_id == user_id)
        .order_by(
            (Memory.embed_model != embedder.model),
            Memory.embedding.cosine_distance(vector),
        )
        .limit(IN_PROMPT)
    )
    return {f"M{i}": (row.id, row.content) for i, row in enumerate(rows, start=1)}


async def extract(
    db: AsyncSession, embedder: Embedder, user_id: uuid.UUID, text: str, message_id: uuid.UUID
) -> None:
    """After a reply, save lasting facts the user stated about themselves."""
    found = await ask_utility(
        "List lasting facts or preferences the user states about themselves in this message, each "
        "as one short sentence about 'the user'. Skip questions, one-off requests, facts about "
        "documents, and anything sensitive. Return an empty list if there are none.",
        text,
        list[str],
    )
    if found is None:
        found = (
            [text] if _STATED.match(text) and len(text) <= MAX_LENGTH and "?" not in text else []
        )
    for item in found:
        try:
            await save(db, embedder, user_id, item, message_id)
        except AppError:
            continue  # sensitive or full: leave it out
