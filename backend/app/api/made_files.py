"""Downloading a file that the AI made in a chat."""

import uuid
from urllib.parse import quote

from fastapi import APIRouter, Response
from sqlalchemy import select

from app.api.deps import CurrentUser, Db
from app.core import heavy
from app.core.errors import not_found
from app.core.ratelimit import check_rate
from app.db.models import MadeFile, Thread
from app.making import service

router = APIRouter(prefix="/made-files", tags=["files"])

DOWNLOADS_PER_MINUTE = 30


@router.get("/{file_id}")
async def get_made_file(
    file_id: uuid.UUID, current: CurrentUser, db: Db, view: bool = False
) -> Response:
    """The file, made now from its stored text. With `view` a PDF opens in the browser."""
    file = await db.scalar(
        select(MadeFile)
        .join(Thread, Thread.id == MadeFile.thread_id)
        .where(MadeFile.id == file_id, Thread.workspace_id == current.workspace_id)
    )
    if not file:
        raise not_found("File")
    check_rate(f"made-file:{current.user.id}", DOWNLOADS_PER_MINUTE)
    name, entries = file.name, file.entries
    await db.close()  # no connection waits while the file is made
    data = await heavy.alone_soon(service.render, name, entries)
    ending = name.rsplit(".", 1)[-1]
    place = "inline" if view and ending == "pdf" else "attachment"
    return Response(
        data,
        media_type=service.MIME[ending],
        headers={
            "Content-Disposition": f"{place}; filename*=UTF-8''{quote(name)}",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )
