"""Everything someone has here, as one ZIP that is put together while it is being sent.

The server has little memory, and the proxy in front of it gives up when no bytes flow. So one file
is in memory at a time, nothing is written to disk, and no database connection waits for a file.
"""

import asyncio
import datetime as dt
import itertools
import json
import logging
import re
import unicodedata
import uuid
import zipfile
import zlib
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from pathlib import PurePath

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from sqlalchemy import select

from app import storage
from app.agent.grounding import saved_citations
from app.api.chat_export import to_markdown
from app.api.deps import CurrentUser, Db
from app.api.shares import share_url
from app.core.errors import AppError
from app.core.logging import event
from app.core.ratelimit import check_rate
from app.db.models import (
    AuthenticatorApp,
    Document,
    Feedback,
    Figure,
    MadeFile,
    McpConnection,
    Memory,
    Message,
    OwnDomain,
    Passkey,
    Project,
    Share,
    ShareLook,
    ShareName,
    Thread,
    UsageDaily,
    User,
)
from app.db.session import SessionLocal
from app.domains import pictures
from app.ingestion.parse import CSV, HTML, MD, TSV, TXT
from app.memory.notes import changes_of

router = APIRouter(tags=["account"])
log = logging.getLogger("askmystuff")

PER_MINUTE = 3
AT_ONCE = 5  # for all people together, because each one keeps a file in memory
FILE_SECONDS = 25  # the website's proxy ends an answer after 30 seconds without a byte
STALLED_SECONDS = 60  # a browser that takes nothing for so long loses its place
# The slowest line that still gets 200 MB: 2 Mbit/s, a weak phone connection. That takes 14 minutes.
# Smaller downloads may be slower, because of the spare time.
SLOWEST_LINE = 250_000  # bytes in a second
SPARE_SECONDS = 3 * 60  # for loading the files, and for chats
PIECE = 256 * 1024
CHATS_PER_QUERY = 10

README = """\
Your data from AskMyStuff
Made on {date}

files/      Your files, exactly as you uploaded them. The files of a project are in a folder with
            its name.
chats/      Your chats, with their sources, as text you can read. They are Markdown files, and every
            text editor opens them.
look/       The logo and the preview picture of your shared chats, if you added them.
data.json   Everything again, for programs: your account, projects, files with their summaries and
            what was seen in their pictures, chats with sources, ratings, shared links and the text
            of files made in them, your own domain, what is remembered about you, how much you used
            each day, and which apps and keys may read your files.

What is not in here: your password, because only a scrambled form of it is stored. And the search
index, which is made from your files and is of no use without the app.

If a file could not be loaded, a note next to this one says which. Then download your data again
later.
"""

_running: set[uuid.UUID] = set()


@dataclass
class _Contents:
    """What was loaded before the first byte went out. Files and chats follow one by one."""

    user: User
    projects: list[Project]
    documents: list[Document]
    memories: list[dict]
    usage: list[dict]
    thread_ids: list[uuid.UUID]
    two_step: dict
    own_domain: dict | None
    look: ShareLook | None
    pictures: dict[uuid.UUID, list[dict]]  # the words about them. They lie in the files themselves.
    connections: list[dict]
    made_at: dt.datetime = field(default_factory=lambda: dt.datetime.now(dt.UTC))


@router.get("/account/export")
async def export_account(current: CurrentUser, db: Db) -> StreamingResponse:
    user_id, workspace_id = current.user.id, current.workspace_id
    check_rate(f"export:{user_id}", PER_MINUTE)
    memories = await db.execute(
        select(Memory.content, Memory.updated_at, Memory.kind, Memory.by_ai)
        .where(Memory.user_id == user_id)
        .order_by(Memory.updated_at)
    )
    usage = await db.scalars(
        select(UsageDaily).where(UsageDaily.user_id == user_id).order_by(UsageDaily.date)
    )
    contents = _Contents(
        user=current.user,
        projects=list(
            await db.scalars(
                select(Project)
                .where(Project.workspace_id == workspace_id)
                .order_by(Project.created_at)
            )
        ),
        documents=list(
            await db.scalars(
                select(Document)
                .where(Document.workspace_id == workspace_id, Document.sha256.is_not(None))
                .order_by(Document.created_at)
            )
        ),
        memories=[
            {
                "content": text,
                "kind": kind,
                "written_by": "AI" if by_ai else "you",
                "updated_at": at,
            }
            for text, at, kind, by_ai in memories
        ],
        two_step=await _two_step(db, user_id),
        own_domain=await _own_domain(db, user_id),
        look=await db.get(ShareLook, user_id),
        pictures=await _pictures(db, workspace_id),
        connections=await _connections(db, user_id),
        usage=[{"date": u.date, "questions": u.requests, "tokens": u.tokens} for u in usage],
        thread_ids=list(
            await db.scalars(
                select(Thread.id)
                .where(Thread.workspace_id == workspace_id)
                .order_by(Thread.updated_at.desc())
            )
        ),
    )
    await db.close()  # gives the connection back before the first file is loaded
    if user_id in _running:
        raise AppError(
            409, "export_running", "Your data is already being downloaded. Wait until that is done."
        )
    if len(_running) >= AT_ONCE:
        raise AppError(
            503,
            "export_busy",
            "Many people are downloading their data. Try again in a few minutes.",
        )
    # Nothing may fail between here and the answer, which gives the place back.
    _running.add(user_id)
    return _Download(contents)


def longest_seconds(documents: list[Document]) -> float:
    """How long one download may keep its place, which someone else may be waiting for."""
    return SPARE_SECONDS + sum(document.size for document in documents) / SLOWEST_LINE


class _Download(StreamingResponse):
    def __init__(self, contents: _Contents):
        self.user_id = contents.user.id
        self.longest = longest_seconds(contents.documents)
        super().__init__(
            _write(contents),
            media_type="application/zip",
            headers={
                "Content-Disposition": "attachment; "
                f'filename="askmystuff-{contents.made_at:%Y-%m-%d}.zip"',
                "Cache-Control": "private, no-store, no-transform",
                "X-Accel-Buffering": "no",
                "X-Content-Type-Options": "nosniff",
            },
        )

    async def __call__(self, scope, receive, send) -> None:
        """Not in the generator, because one that never started has no end to clean up in."""

        async def send_in_time(message) -> None:
            async with asyncio.timeout(STALLED_SECONDS):
                await send(message)

        try:
            async with asyncio.timeout(self.longest):
                await super().__call__(scope, receive, send_in_time)
        finally:
            _running.discard(self.user_id)


async def _write(contents: _Contents) -> AsyncIterator[bytes]:
    names = _Names()
    folders = {
        p.id: (names.unique("files/", p.name), names.unique("chats/", p.name))
        for p in contents.projects
    }
    archive = _Zip()
    now, missing = contents.made_at, 0
    readme = README.format(date=f"{now.day} {now:%B %Y}")
    async for part in archive.add("README.txt", _cut(readme.encode()), now):
        yield part

    files = []
    for document in contents.documents:
        project = folders.get(document.project_id)
        folder = f"{project[0]}/" if project else "files/"
        path = None
        data = await _load(document.storage_path)
        if data is None:
            missing += 1
            # Written at once, so bytes keep flowing when one file after the other is slow.
            path_of_note = names.unique("", f"Missing file - {document.name}", ".txt")
            note = f"{document.name} could not be loaded. Download your data again later.\n"
            async for part in archive.add(path_of_note, _cut(note.encode()), now):
                yield part
        else:
            path = names.unique(folder, document.name, PurePath(document.storage_path).suffix)
            text = document.mime in (TXT, MD, CSV, TSV, HTML)
            async for part in archive.add(path, _cut(data), document.created_at, squeeze=text):
                yield part
        data = None  # or it would still be in memory while the next one is loaded
        about = contents.pictures.get(document.id, [])
        files.append(_file_out(document, path) | {"pictures": about})

    for kind, ending in pictures.ENDING.items() if contents.look else ():
        token = getattr(contents.look, kind)
        if token and (data := await _load(pictures.key(token, kind))):
            async for part in archive.add(f"look/{kind}.{ending}", _cut(data), now, squeeze=False):
                yield part

    chats: dict[uuid.UUID, str] = {}
    async for thread, rows, *_ in _chats(contents.thread_ids):
        project = folders.get(thread.project_id)
        folder = f"{project[1]}/" if project else "chats/"
        chats[thread.id] = names.unique(folder, thread.title, ".md")
        text = to_markdown(thread, [message for message, _ in rows])
        async for part in archive.add(chats[thread.id], _cut(text.encode()), thread.updated_at):
            yield part

    async for part in archive.add("data.json", _json(contents, files, chats), now):
        yield part
    yield archive.close()
    event("export", files=len(files), missing=missing, chats=len(chats))


async def _two_step(db: Db, user_id: uuid.UUID) -> dict:
    """What is set up, without a key or a code."""
    app = await db.scalar(
        select(AuthenticatorApp.created_at).where(AuthenticatorApp.user_id == user_id)
    )
    passkeys = await db.execute(
        select(Passkey.name, Passkey.created_at, Passkey.last_used_at)
        .where(Passkey.user_id == user_id)
        .order_by(Passkey.created_at)
    )
    return {
        "authenticator_app_since": app,
        "passkeys": [
            {"name": name, "created_at": made, "last_used_at": used}
            for name, made, used in passkeys
        ],
    }


async def _own_domain(db: Db, user_id: uuid.UUID) -> dict | None:
    domain = await db.scalar(select(OwnDomain).where(OwnDomain.user_id == user_id))
    if not domain:
        return None
    names = await db.execute(
        select(ShareName.name, ShareName.thread_id).where(ShareName.domain_id == domain.id)
    )
    return {
        "name": domain.name,
        "status": domain.status,
        "created_at": domain.created_at,
        "short_names": [{"name": name, "chat_id": chat} for name, chat in names],
    }


async def _pictures(db: Db, workspace_id: uuid.UUID) -> dict[uuid.UUID, list[dict]]:
    found: dict[uuid.UUID, list[dict]] = {}
    rows = await db.execute(
        select(Figure.document_id, Figure.page, Figure.caption, Figure.description)
        .join(Document, Document.id == Figure.document_id)
        .where(Document.workspace_id == workspace_id)
        .order_by(Figure.document_id, Figure.seq)
    )
    for document_id, page, caption, description in rows:
        about = {"page": page, "caption": caption, "description": description or None}
        found.setdefault(document_id, []).append(about)
    return found


async def _connections(db: Db, user_id: uuid.UUID) -> list[dict]:
    """What may read this account over MCP, without a key or a token."""
    c = McpConnection
    rows = await db.execute(
        select(c.kind, c.name, c.scopes, c.created_at, c.last_used_at, c.expires_at)
        .where(c.user_id == user_id)
        .order_by(c.created_at)
    )
    return [dict(row._mapping) for row in rows]


async def _load(key: str) -> bytes | None:
    try:
        async with asyncio.timeout(FILE_SECONDS):
            return await storage.load(key)
    except Exception:
        log.warning("a file was left out of an export", exc_info=True)
        return None


async def _chats(
    ids: list[uuid.UUID],
) -> AsyncIterator[
    tuple[Thread, list[tuple[Message, Feedback | None]], Share | None, list[MadeFile]]
]:
    """A few at a time, and never with an open connection while the browser is slow."""
    for start in range(0, len(ids), CHATS_PER_QUERY):
        some = ids[start : start + CHATS_PER_QUERY]
        async with SessionLocal() as db:
            threads = {t.id: t for t in await db.scalars(select(Thread).where(Thread.id.in_(some)))}
            shares = {
                s.thread_id: s
                for s in await db.scalars(select(Share).where(Share.thread_id.in_(some)))
            }
            made: dict[uuid.UUID, list[MadeFile]] = {i: [] for i in some}
            files = select(MadeFile).where(MadeFile.thread_id.in_(some))
            for file in await db.scalars(files.order_by(MadeFile.created_at)):
                made[file.thread_id].append(file)
            messages: dict[uuid.UUID, list] = {i: [] for i in some}
            rows = await db.execute(
                select(Message, Feedback)
                .outerjoin(Feedback, Feedback.message_id == Message.id)
                .where(Message.thread_id.in_(some))
                .order_by(Message.seq)
            )
            for message, feedback in rows:
                messages[message.thread_id].append((message, feedback))
        for i in some:
            if i in threads:  # it may have been deleted meanwhile
                yield threads[i], messages[i], shares.get(i), made[i]


# --- data.json


def _dump(value, indent: int | None = None) -> str:
    return json.dumps(value, ensure_ascii=False, indent=indent, default=str)


async def _json(
    contents: _Contents, files: list[dict], paths: dict[uuid.UUID, str]
) -> AsyncIterator[bytes]:
    """Chats are the long part, so they are read again and added one by one."""
    user = contents.user
    head = {
        "made_at": contents.made_at,
        "account": {
            "name": user.name,
            "email": user.email,
            "created_at": user.created_at,
            "has_password": user.password_hash is not None,
            "signs_in_with_google": user.google_id is not None,
            "email_verified_at": user.email_verified_at,
            "two_step_login": contents.two_step,
            "connected_apps_and_keys": contents.connections,
            "memory_enabled": user.memory_enabled,
            "memory_auto": user.memory_auto,
        },
        "projects": [
            {"id": p.id, "name": p.name, "created_at": p.created_at} for p in contents.projects
        ],
        "files": files,
        "memories": contents.memories,
        "usage": contents.usage,
        "own_domain": contents.own_domain,
        "look_of_shared_chats": contents.look
        and {"name": contents.look.name, "accent": contents.look.accent},
    }
    yield _dump(head, indent=2).removesuffix("\n}").encode()
    before = ',\n  "chats": [\n'
    async for thread, rows, share, made in _chats(list(paths)):
        chat = _chat_out(thread, paths[thread.id], rows, share, made)
        yield (before + _dump(chat)).encode()
        before = ",\n"
    yield b"\n  ]\n}\n" if paths else b',\n  "chats": []\n}\n'


def _file_out(document: Document, path: str | None) -> dict:
    return {
        "id": document.id,
        "name": document.name,
        "path": path,  # where it is in the ZIP, or null if it could not be loaded
        "project_id": document.project_id,
        "type": document.mime,
        "size": document.size,
        "pages": document.pages if document.paged else None,
        "status": document.status,
        "error": document.error,
        "summary": document.summary,
        "created_at": document.created_at,
    }


def _chat_out(
    thread: Thread,
    path: str,
    rows: list[tuple[Message, Feedback | None]],
    share: Share | None,
    made: list[MadeFile],
) -> dict:
    return {
        "id": thread.id,
        "title": thread.title,
        "path": path,
        "project_id": thread.project_id,
        "file_ids": thread.scope_document_ids,
        "pinned": thread.pinned,
        "summary": thread.summary,
        "updated_at": thread.updated_at,
        "messages": [_message_out(message, feedback) for message, feedback in rows],
        "made_files": [
            {
                "name": file.name,
                "created_at": file.created_at,
                "files": [{k: e[k] for k in ("name", "content", "sources")} for e in file.entries],
            }
            for file in made
        ],
        "shared_link": share
        and {
            "url": share_url(share),
            "title": share.title,
            "created_at": share.created_at,
            "updated_at": share.updated_at,
            "messages": share.messages,  # the copy that people with the link see
        },
    }


def _message_out(message: Message, feedback: Feedback | None) -> dict:
    out = {
        "role": message.role,
        "text": "".join(p["text"] for p in message.parts if p["type"] == "text"),
        "created_at": message.created_at,
    }
    if message.role == "user":
        return out
    failed = [p["data"]["message"] for p in message.parts if p["type"] == "data-failed"]
    return out | {
        "problem": failed[0] if failed else None,
        "model": message.model,
        "sources": [
            {key: value for key, value in citation.items() if key != "chunk_id"}
            for citation in saved_citations(out["text"], message.citations)
        ],
        "steps": [
            {"tool": p["type"].removeprefix("tool-"), "input": p["input"]}
            for p in message.parts
            if p["type"].startswith("tool-")
        ],
        "memory_changes": [
            {key: change.get(key) for key in ("action", "text", "old_text", "undone")}
            for change in changes_of(message)
        ],
        "rating": feedback.rating if feedback else None,
        "comment": feedback.note if feedback else None,
    }


# --- names


# Not possible in a Windows name, or signs that turn the reading direction and so hide an ending.
_FORBIDDEN = re.compile(r'[\\/:*?"<>|\x00-\x1f\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069]+')
_RESERVED = re.compile(r"(con|prn|aux|nul|(com|lpt)[0-9¹²³])(\..*)?", re.IGNORECASE)


def safe_name(name: str) -> str:
    """A name that works on Windows, macOS and Linux, and can only ever be a name in its folder."""
    name = " ".join(_FORBIDDEN.sub(" ", unicodedata.normalize("NFC", name)).split()).strip(" .")
    # Linux counts bytes, and one sign can take four of them.
    name = name[:80].encode()[:200].decode(errors="ignore").strip(" .") or "unnamed"
    return f"_{name}" if _RESERVED.fullmatch(name) else name


class _Names:
    """Hands out each path once. Windows and macOS see names that differ in case as the same."""

    def __init__(self) -> None:
        self.taken: set[str] = set()

    def unique(self, folder: str, name: str, ending: str = "") -> str:
        if ending and name.lower().endswith(ending):
            name = name[: -len(ending)]
        name = safe_name(name)
        for number in itertools.count(1):
            path = f"{folder}{name}{f' ({number})' if number > 1 else ''}{ending}"
            if path.casefold() not in self.taken:
                self.taken.add(path.casefold())
                return path


# --- the ZIP


async def _cut(data: bytes) -> AsyncIterator[bytes]:
    for start in range(0, len(data), PIECE):
        yield data[start : start + PIECE]


class _Zip:
    """A ZIP file that is handed out in pieces while it is written."""

    def __init__(self) -> None:
        self.ready: list[bytes] = []
        self.archive = zipfile.ZipFile(self, "w")

    def write(self, data: bytes) -> int:
        """Called by zipfile, which takes this object for the file it writes to."""
        self.ready.append(bytes(data))
        return len(data)

    def flush(self) -> None: ...

    def take(self) -> bytes:
        data = b"".join(self.ready)
        self.ready.clear()
        return data

    async def add(
        self, path: str, pieces: AsyncIterator[bytes], when: dt.datetime, *, squeeze: bool = True
    ) -> AsyncIterator[bytes]:
        entry = zipfile.ZipInfo(path, when.astimezone(dt.UTC).timetuple()[:6])
        # Deflate without compressing costs no more than storing. Its end can be found by programs
        # that read a ZIP from front to back, which is not so for a stored file of unknown length.
        entry.compress_type = zipfile.ZIP_DEFLATED
        entry.compress_level = zlib.Z_DEFAULT_COMPRESSION if squeeze else zlib.Z_NO_COMPRESSION
        entry.external_attr = 0o644 << 16
        with self.archive.open(entry, "w") as target:
            async for piece in pieces:
                # In a thread, so that other people's requests go on meanwhile.
                await asyncio.to_thread(target.write, piece)
                if data := self.take():
                    yield data
        yield self.take()

    def close(self) -> bytes:
        self.archive.close()
        return self.take()
