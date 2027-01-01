"""What is inside a file besides its text: the pictures in it, and the rows of a table."""

import uuid

from fastapi import APIRouter, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import storage
from app.api.deps import CurrentUser, Db
from app.core.errors import not_found
from app.db.models import Chunk, Document, Figure, Job, TablePart
from app.ingestion.figure_jobs import LATER, figure_out
from app.rag.table_math import shown

router = APIRouter(prefix="/documents", tags=["documents"])


async def figures_of(db: AsyncSession, document_id: uuid.UUID) -> dict:
    """The pictures of a file, and if more words or pictures are still on their way."""
    figures = await db.scalars(
        select(Figure).where(Figure.document_id == document_id).order_by(Figure.seq)
    )
    waiting = await db.scalar(
        select(Job.id)
        .where(
            Job.document_id == document_id,
            Job.type != "ingest",
            Job.status.in_([LATER, "running"]),
        )
        .limit(1)
    )
    return {
        "figures": [
            figure_out(figure) | {"page": figure.page, "description": figure.description or None}
            for figure in figures
        ],
        "figures_waiting": waiting is not None,
    }


async def rows_of(db: AsyncSession, chunk: Chunk) -> dict | None:
    """The cited rows as a table. The rows and the lines of the passage are in the same order."""
    last = chunk.content.count("\n") + 1
    header, rows = None, []
    parts = await db.scalars(
        select(TablePart)
        .where(
            TablePart.document_id == chunk.document_id,
            TablePart.first_row <= chunk.page_end,
            TablePart.last_row >= chunk.page_start,
        )
        .order_by(TablePart.seq)
    )
    for part in parts:
        if part.sheet and not (chunk.section or "").startswith(f"{part.sheet}, row"):
            continue
        for number, cells in part.rows:
            if chunk.page_start <= number <= chunk.page_end:
                header = part.header
                rows.append({"number": number, "cells": [shown(cell) for cell in cells]})
    return {"header": header, "rows": rows} if len(rows) == last else None


@router.get("/{document_id}/figures/{figure_id}")
async def get_figure(
    document_id: uuid.UUID, figure_id: uuid.UUID, request: Request, current: CurrentUser, db: Db
) -> Response:
    """A picture from a file. The browser keeps it, but asks each time if it may still show it."""
    path = await db.scalar(
        select(Figure.storage_path)
        .join(Document, Document.id == Figure.document_id)
        .where(
            Figure.id == figure_id,
            Figure.document_id == document_id,
            Document.workspace_id == current.workspace_id,
        )
    )
    if not path:
        raise not_found("Picture")
    # The id is made from the picture, so the same id is always the same picture.
    headers = {"ETag": f'"{figure_id}"', "Cache-Control": "private, no-cache"}
    if str(figure_id) in request.headers.get("if-none-match", ""):
        return Response(status_code=304, headers=headers)
    try:
        data = await storage.load(path)
    except FileNotFoundError:
        raise not_found("Picture") from None
    headers |= {"X-Content-Type-Options": "nosniff", "Content-Disposition": "inline"}
    return Response(data, media_type="image/webp", headers=headers)
