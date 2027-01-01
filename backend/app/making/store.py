"""Made files in the database, and how someone gets one."""

import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import heavy
from app.db.models import MadeFile, Thread
from app.making import service

KEEP = 100  # of one person. The oldest one goes when there are more.


async def keep(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    thread_id: uuid.UUID,
    entries: list[dict],
    as_zip: str | None,
) -> dict:
    """Saves what the AI wrote, once it could really be made into a file."""
    if as_zip or len(entries) > 1:
        name = service.file_name(as_zip or entries[0]["title"]) + ".zip"
    else:
        name = entries[0]["name"]
    size = len(await heavy.alone(service.render, name, entries))
    file = MadeFile(id=uuid.uuid4(), thread_id=thread_id, name=name, entries=entries, size=size)
    db.add(file)
    await db.flush()
    too_old = (
        select(MadeFile.id)
        .join(Thread, Thread.id == MadeFile.thread_id)
        .where(Thread.workspace_id == workspace_id)
        .order_by(MadeFile.created_at.desc(), MadeFile.id)
        .offset(KEEP)
    )
    await db.execute(delete(MadeFile).where(MadeFile.id.in_(too_old)))
    await db.commit()
    return {
        "id": str(file.id),
        "name": name,
        "size": size,
        "contains": [entry["name"] for entry in entries] if name.endswith(".zip") else [],
    }
