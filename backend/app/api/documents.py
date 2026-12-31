import asyncio
import datetime as dt
import hashlib
import uuid
from pathlib import PurePath
from urllib.parse import quote

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import storage
from app.api.deps import CurrentUser, Db
from app.api.file_parts import figures_of, rows_of
from app.api.projects import own_project
from app.core.config import get_settings
from app.core.errors import AppError, not_found
from app.core.ratelimit import check_rate
from app.db.models import Chunk, DocTree, Document, Job, Workspace
from app.ingestion import web, worker
from app.ingestion.figure_jobs import forget, stored_paths
from app.ingestion.images import clean
from app.ingestion.parse import (
    EXTENSIONS,
    HTML,
    MD,
    PDF,
    PHOTOS,
    TABLES,
    TXT,
    UnreadableFile,
    sniff_mime,
)
from app.rag.search import passages_query

router = APIRouter(prefix="/documents", tags=["documents"])

# An upload that has not finished by now never will.
ABANDONED = dt.timedelta(hours=1)


class UploadRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    size: int = Field(gt=0)
    project_id: uuid.UUID | None = None


class WebAddress(BaseModel):
    url: str = Field(min_length=1, max_length=2000)
    project_id: uuid.UUID | None = None


class Change(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    project_id: uuid.UUID | None = None  # sent as null to take the file out of its project


def document_out(document: Document) -> dict:
    return {
        "id": str(document.id),
        "name": document.name,
        "project_id": str(document.project_id) if document.project_id else None,
        "mime": document.mime,
        "size": document.size,
        "pages": document.pages if document.paged else None,
        "status": document.status,
        "error": document.error,
        "created_at": document.created_at.isoformat(),
    }


async def own_document(db: AsyncSession, current: CurrentUser, document_id: uuid.UUID) -> Document:
    document = await db.get(Document, document_id)
    if not document or document.workspace_id != current.workspace_id:
        raise not_found("File")
    return document


def _too_big() -> AppError:
    limit = get_settings().max_file_mb
    message = f"This file is over the {limit} MB limit."
    return AppError(413, "too_large", message, values={"limit": limit})


@router.post("/upload-url", status_code=201)
async def create_upload(body: UploadRequest, current: CurrentUser, db: Db) -> dict:
    document = await _new_document(db, current, body)
    return {
        "document": document_out(document),
        "upload_url": f"/api/v1/documents/{document.id}/content",
    }


@router.post("/from-url", status_code=202)
async def add_web_page(body: WebAddress, current: CurrentUser, db: Db) -> dict:
    """Add a public web page. It becomes a file like any other."""
    check_rate(f"web:{current.user.id}", 10)
    if body.project_id:
        await own_project(db, current, body.project_id)
        await db.rollback()  # no connection is held while the website answers
    page = await web.fetch(body.url.strip())
    wanted = UploadRequest(name=page.name, size=len(page.data), project_id=body.project_id)
    document = await _new_document(db, current, wanted)
    await storage.save(document.storage_path, page.data)
    return await _accept(db, current, document, page.data)


async def _new_document(db: AsyncSession, current: CurrentUser, body: UploadRequest) -> Document:
    """A row for a file that is on its way, if it is allowed and there is room."""
    settings = get_settings()
    # Drop any folder the browser sent along with the name.
    name = PurePath(body.name.replace("\\", "/")).name.strip()
    extension = PurePath(name).suffix.lower()
    if extension not in EXTENSIONS:
        raise AppError(
            415,
            "bad_type",
            "This kind of file does not work. Use PDF, Word, Excel, CSV, PowerPoint, text, "
            "Markdown, HTML or a PNG, JPG or WebP photo.",
        )
    if body.size > settings.max_file_bytes:
        raise _too_big()
    if body.project_id:
        await own_project(db, current, body.project_id)
    # Uploads of one person count one after another, or many at once could pass the limit.
    await db.execute(
        select(Workspace.id).where(Workspace.id == current.workspace_id).with_for_update()
    )
    abandoned = await db.scalars(
        select(Document).where(
            Document.workspace_id == current.workspace_id,
            Document.sha256.is_(None),
            Document.created_at < dt.datetime.now(dt.UTC) - ABANDONED,
        )
    )
    # They are not in the list of files, so nobody could delete them to make room.
    left_over = [document.storage_path for document in abandoned]
    await db.execute(delete(Document).where(Document.storage_path.in_(left_over)))
    count = await db.scalar(
        select(func.count())
        .select_from(Document)
        .where(Document.workspace_id == current.workspace_id)
    )
    if count >= settings.max_files:
        raise AppError(
            409,
            "too_many_files",
            f"You can keep {settings.max_files} files. Delete one first.",
            values={"limit": settings.max_files},
        )
    document_id = uuid.uuid4()
    document = Document(
        id=document_id,
        workspace_id=current.workspace_id,
        project_id=body.project_id,
        name=name,
        mime=EXTENSIONS[extension],
        size=body.size,
        storage_path=f"{current.workspace_id}/{document_id}{extension}",
    )
    db.add(document)
    await db.commit()
    await db.refresh(document)
    for path in left_over:
        await storage.delete(path)
    return document


@router.put("/{document_id}/content", status_code=204)
async def upload_content(
    document_id: uuid.UUID, request: Request, current: CurrentUser, db: Db
) -> None:
    document = await own_document(db, current, document_id)
    if document.status != "uploaded":
        raise AppError(409, "already_uploaded", "This file has already been uploaded.")
    data = bytearray()
    async for part in request.stream():
        data += part
        if len(data) > get_settings().max_file_bytes:
            await db.delete(document)
            await db.commit()
            raise _too_big()
    await storage.save(document.storage_path, bytes(data))


@router.post("/{document_id}/complete", status_code=202)
async def complete_upload(document_id: uuid.UUID, current: CurrentUser, db: Db) -> dict:
    document = await own_document(db, current, document_id)
    if document.sha256:
        return document_out(document)  # already queued
    try:
        data = await storage.load(document.storage_path)
    except FileNotFoundError:
        raise AppError(409, "no_content", "The file content has not arrived yet.") from None
    return await _accept(db, current, document, data)


async def _accept(db: AsyncSession, current: CurrentUser, document: Document, data: bytes) -> dict:
    """Check the real content and queue the file. A bad or known file is removed again."""
    digest = hashlib.sha256(data).hexdigest()
    twin = await db.scalar(
        select(Document.name).where(
            Document.workspace_id == current.workspace_id, Document.sha256 == digest
        )
    )
    problem = None
    if twin:
        message = f"You already have this file, saved as {twin}."
        problem = AppError(409, "duplicate", message, values={"name": twin})
    else:
        try:
            document.mime = sniff_mime(data, PurePath(document.storage_path).suffix)
        except UnreadableFile as exc:
            problem = AppError(415, exc.code, str(exc), values=exc.values)
    if problem:
        await _remove(db, document)
        raise problem
    document.sha256 = digest
    document.size = len(data)
    db.add(Job(document_id=document.id))
    await db.commit()
    worker.wake()
    return document_out(document)


@router.get("")
async def list_documents(current: CurrentUser, db: Db) -> list[dict]:
    rows = await db.scalars(
        select(Document)
        .where(Document.workspace_id == current.workspace_id, Document.sha256.is_not(None))
        .order_by(Document.created_at.desc())
    )
    return [document_out(d) for d in rows]


@router.get("/{document_id}")
async def get_document(document_id: uuid.UUID, current: CurrentUser, db: Db) -> dict:
    document = await own_document(db, current, document_id)
    tree = await db.get(DocTree, document_id)
    passages = await db.scalar(
        select(func.count()).select_from(Chunk).where(Chunk.document_id == document_id)
    )
    return document_out(document) | {
        "outline": tree.tree if tree else [],
        "passages": passages,
        "summary": document.summary,
        **await figures_of(db, document_id),
    }


# What a browser can show by itself. Text goes out as plain text, so nothing in it ever runs. All
# other kinds are downloaded.
SHOWN = {
    PDF: PDF,
    TXT: "text/plain; charset=utf-8",
    MD: "text/plain; charset=utf-8",
    **{photo: "image/webp" for photo in PHOTOS},
}
# A web page is downloaded under a type that no browser would ever run here.
DOWNLOADED = {HTML: "application/octet-stream"}
# Drawing a photo takes a lot of memory for a moment.
_one_photo = asyncio.Semaphore(1)


@router.get("/{document_id}/file")
async def get_file(document_id: uuid.UUID, current: CurrentUser, db: Db) -> Response:
    """The file as it was uploaded. PDF, text and photos open in the browser, the others are
    downloaded. A photo goes out upright and without the place and time that a camera adds."""
    document = await own_document(db, current, document_id)
    if not document.sha256:
        raise not_found("File")
    try:
        data = await storage.load(document.storage_path)
    except FileNotFoundError:
        raise not_found("File") from None
    name = document.name
    if document.mime in PHOTOS:
        async with _one_photo:
            try:
                data = (await asyncio.to_thread(clean, data, 4000)).data
            except UnreadableFile as exc:
                raise AppError(415, "photo_damaged", str(exc)) from None
        name = PurePath(name).stem + ".webp"
    place = "inline" if document.mime in SHOWN else "attachment"
    return Response(
        data,
        media_type=SHOWN.get(document.mime) or DOWNLOADED.get(document.mime, document.mime),
        headers={
            "Content-Disposition": f"{place}; filename*=UTF-8''{quote(name)}",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.patch("/{document_id}")
async def change_document(
    document_id: uuid.UUID, body: Change, current: CurrentUser, db: Db
) -> dict:
    """Rename a file, move it to a project, or both."""
    document = await own_document(db, current, document_id)
    if body.name is not None:
        name, extension = body.name.strip(), PurePath(document.storage_path).suffix
        if not name:
            raise AppError(422, "empty_file_name", "Give the file a name.")
        document.name = name if name.lower().endswith(extension) else f"{name}{extension}"
    if "project_id" in body.model_fields_set:
        if body.project_id:
            await own_project(db, current, body.project_id)
        document.project_id = body.project_id
    await db.commit()
    return document_out(document)


async def _remove(db: AsyncSession, document: Document) -> None:
    path = document.storage_path
    # The lock lets a worker that is saving pictures finish first, so that none is missed.
    await db.execute(select(Document.id).where(Document.id == document.id).with_for_update())
    pictures = await stored_paths(db, document.id)
    await db.delete(document)  # passages, tree, rows, pictures and jobs go with it
    await db.commit()
    await storage.delete(path)
    await forget(pictures)


@router.delete("/{document_id}", status_code=204)
async def delete_document(document_id: uuid.UUID, current: CurrentUser, db: Db) -> None:
    await _remove(db, await own_document(db, current, document_id))


@router.post("/{document_id}/retry", status_code=202)
async def retry_document(document_id: uuid.UUID, current: CurrentUser, db: Db) -> dict:
    document = await own_document(db, current, document_id)
    if document.status not in ("ready", "failed"):
        raise AppError(409, "busy", "This file is already being processed.")
    document.status, document.error = "uploaded", None
    await db.execute(delete(Job).where(Job.document_id == document_id))
    db.add(Job(document_id=document_id))
    await db.commit()
    worker.wake()
    return document_out(document)


@router.get("/{document_id}/passages/{chunk_id}")
async def get_passage(
    document_id: uuid.UUID, chunk_id: uuid.UUID, current: CurrentUser, db: Db
) -> dict:
    """One cited passage, with the text just before and after it for context."""
    row = (
        await db.execute(
            passages_query(current.workspace_id).where(
                Chunk.id == chunk_id, Chunk.document_id == document_id
            )
        )
    ).first()
    if not row:
        raise not_found("Passage")
    chunk, document = row
    around = dict(
        (
            await db.execute(
                select(Chunk.seq, Chunk.content).where(
                    Chunk.document_id == document_id,
                    Chunk.seq.in_([chunk.seq - 1, chunk.seq + 1]),
                    # A picture stands at the end of the list, wherever it is in the file.
                    Chunk.figure.is_(None),
                    # The rows around are not needed, because each group makes sense alone.
                    document.mime not in TABLES and chunk.figure is None,
                )
            )
        ).all()
    )
    return {
        "chunk_id": str(chunk.id),
        "document_id": str(document.id),
        "document_name": document.name,
        "page_start": chunk.page_start if document.paged else None,
        "page_end": chunk.page_end if document.paged else None,
        "section": chunk.section,
        "content": chunk.content,
        "before": around.get(chunk.seq - 1),
        "after": around.get(chunk.seq + 1),
        "table": await rows_of(db, chunk) if document.mime in TABLES else None,
        "figure": chunk.figure,
    }
