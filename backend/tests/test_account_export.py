"""Downloading everything at once: what is in the ZIP, what is not, and what can go wrong."""

import asyncio
import io
import json
import zipfile

import pytest
from sqlalchemy import update

from app import storage
from app.api import account_export
from app.api import chat as chat_api
from app.api.account_export import safe_name
from app.db.models import Document, Project, Thread
from app.db.session import SessionLocal, engine
from app.main import app
from tests.conftest import SAMPLES
from tests.passkey_device import Device, add_passkey

LEASE = "rental-agreement.pdf"
API = "fernhill-api-handbook.md"


async def export(client) -> zipfile.ZipFile:
    response = await client.get("/account/export")
    assert response.status_code == 200, response.text
    archive = zipfile.ZipFile(io.BytesIO(response.content))
    assert archive.testzip() is None
    return archive


def everything(archive: zipfile.ZipFile) -> dict:
    return json.loads(archive.read("data.json"))


async def rename(model, row_id: str, **values) -> None:
    """Straight in the database, for names the API would refuse or tidy up."""
    async with SessionLocal() as db:
        await db.execute(update(model).where(model.id == row_id).values(**values))
        await db.commit()


async def test_the_zip_has_files_chats_and_data(client):
    lease = await client.upload_sample(LEASE)
    project = (await client.post("/projects", json={"name": "Flat"})).json()["id"]
    handbook = await client.upload_sample(API)
    await client.patch(f"/documents/{handbook}", json={"project_id": project})
    answer = await client.ask("How much is the late fee?")
    rating = {"message_id": answer.final["messageId"], "rating": "down", "note": "Too short"}
    await client.post("/feedback", json=rating)
    inside = {"title": "Limits", "project_id": project}
    await client.post("/threads", json=inside)
    await client.post("/memories", json={"content": "I prefer short answers"})
    await chat_api.background_done()  # the note that is written after an answer

    response = await client.get("/account/export")
    assert response.headers["content-type"] == "application/zip"
    assert "no-store" in response.headers["cache-control"]
    assert response.headers["content-disposition"].endswith('.zip"')
    archive = await export(client)
    assert archive.namelist() == [
        "README.txt",
        f"files/{LEASE}",
        f"files/Flat/{API}",
        "chats/Flat/Limits.md",
        f"chats/{(await client.get('/threads')).json()[1]['title']}.md".replace("?", ""),
        "data.json",
    ]
    # The very same bytes, the PDF without wasting time on compressing it again.
    for name, path in ((LEASE, f"files/{LEASE}"), (API, f"files/Flat/{API}")):
        assert archive.read(path) == (SAMPLES / name).read_bytes()
    pdf, text = archive.getinfo(f"files/{LEASE}"), archive.getinfo(f"files/Flat/{API}")
    assert pdf.compress_size >= pdf.file_size and text.compress_size < text.file_size
    assert "[^2-1]: rental-agreement.pdf, page 1" in archive.read(archive.namelist()[4]).decode()

    data = everything(archive)
    assert data["account"]["name"] == "Test Person" and data["account"]["has_password"] is True
    assert [p["name"] for p in data["projects"]] == ["Flat"]
    first, second = data["files"]
    assert first["id"] == lease and first["path"] == f"files/{LEASE}"
    assert first["status"] == "ready" and first["project_id"] is None
    assert second["project_id"] == project
    remembered = {(m["content"], m["kind"], m["written_by"]) for m in data["memories"]}
    assert remembered == {
        ("I prefer short answers", "about", "you"),
        (f"How much is the late fee? ({LEASE})", "work", "AI"),
    }
    assert data["usage"][0]["questions"] == 1
    empty, chat = data["chats"]
    assert empty["messages"] == [] and empty["project_id"] == project
    question, reply = chat["messages"]
    assert question["text"] == "How much is the late fee?"
    assert reply["sources"][0]["document_name"] == LEASE and reply["sources"][0]["quotes"]
    assert (reply["rating"], reply["comment"]) == ("down", "Too short")
    assert reply["memory_changes"][0]["text"] == f"How much is the late fee? ({LEASE})"
    assert reply["steps"][0]["tool"] == "search_documents"


async def test_an_empty_account_can_be_downloaded(client):
    archive = await export(client)
    assert archive.namelist() == ["README.txt", "data.json"]
    data = everything(archive)
    assert data["files"] == data["chats"] == data["projects"] == data["memories"] == []


async def test_no_secrets_and_nothing_of_other_people(make_client):
    alice, bob = await make_client("alice@example.com"), await make_client("bob@example.com")
    await alice.upload_sample(LEASE)
    await alice.ask("How much is the late fee?")
    await alice.post("/projects", json={"name": "Alice's flat"})
    await alice.post("/memories", json={"content": "I rent a flat"})
    archive = await export(bob)
    assert archive.namelist() == ["README.txt", "data.json"]
    assert b"alice" not in archive.read("data.json").lower()

    # A scrambled password, a session token or a vector has no place in it either.
    added = await add_passkey(alice, Device())
    archive = await export(alice)
    two_step = json.loads(archive.read("data.json"))["account"]["two_step_login"]
    assert set(two_step["passkeys"][0]) == {"name", "created_at", "last_used_at"}
    assert added.json()["backup_codes"][0].encode() not in archive.read("data.json")
    whole = b"".join(archive.read(name) for name in archive.namelist() if name.endswith(".json"))
    token = alice.cookies["ams_session"]
    for secret in (
        b"argon2",
        b"password_hash",
        token.encode(),
        b"token_hash",
        b"embedding",
        b"public_key",
    ):
        assert secret not in whole
    assert b"bob@example.com" not in whole


async def test_signed_out_people_get_nothing(anonymous):
    assert (await anonymous.get("/account/export")).status_code == 401


async def test_a_file_that_cannot_be_loaded_is_left_out_and_named(client, monkeypatch):
    await client.upload_sample(LEASE)
    await client.upload_sample(API)
    real = storage.load

    async def broken(key: str) -> bytes:
        if key.endswith(".pdf"):
            raise OSError("storage is down")
        return await real(key)

    monkeypatch.setattr(storage, "load", broken)
    archive = await export(client)
    assert archive.namelist() == [
        "README.txt",
        "Missing file - rental-agreement.pdf.txt",
        f"files/{API}",
        "data.json",
    ]
    assert LEASE in archive.read("Missing file - rental-agreement.pdf.txt").decode()
    assert [f["path"] for f in everything(archive)["files"]] == [None, f"files/{API}"]


async def test_a_file_that_takes_too_long_is_left_out(client, monkeypatch):
    await client.upload_sample(LEASE)

    async def slow(_: str) -> bytes:
        await asyncio.sleep(30)

    monkeypatch.setattr(storage, "load", slow)
    monkeypatch.setattr(account_export, "FILE_SECONDS", 0.05)
    assert "Missing file - rental-agreement.pdf.txt" in (await export(client)).namelist()


async def test_one_download_at_a_time_without_holding_a_connection(make_client, monkeypatch):
    client, other = await make_client(), await make_client()
    await client.upload_sample(LEASE)
    real, loading, go_on = storage.load, asyncio.Event(), asyncio.Event()

    async def slow(key: str) -> bytes:
        loading.set()
        await go_on.wait()
        return await real(key)

    monkeypatch.setattr(storage, "load", slow)
    first = asyncio.create_task(client.get("/account/export"))
    await loading.wait()
    assert engine.pool.checkedout() == 0
    second = await client.get("/account/export")
    assert second.status_code == 409 and second.json()["error"]["code"] == "export_running"
    assert (await other.get("/account/export")).status_code == 200
    monkeypatch.setattr(account_export, "AT_ONCE", 1)
    assert (await other.get("/account/export")).status_code == 503
    go_on.set()
    assert (await first).status_code == 200
    # The place is free again, but asking over and over is not.
    assert (await client.get("/account/export")).status_code == 200
    assert (await client.get("/account/export")).status_code == 429


async def test_a_browser_that_leaves_gives_its_place_back(client, monkeypatch):
    await client.upload_sample(LEASE)
    loading = asyncio.Event()

    async def forever(_: str) -> bytes:
        loading.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(storage, "load", forever)
    leaving = asyncio.create_task(client.get("/account/export"))
    await loading.wait()
    assert len(account_export._running) == 1
    leaving.cancel()
    with pytest.raises(asyncio.CancelledError):
        await leaving
    assert not account_export._running


async def read(client, take) -> int:
    """The export as a browser gets it, which calls `take` before each piece. Returns the bytes."""
    request = client.build_request("GET", "/account/export")
    received = 0

    async def receive() -> dict:
        return await asyncio.Event().wait()

    async def send(message: dict) -> None:
        nonlocal received
        if message["type"] == "http.response.body":
            await take()
            received += len(message["body"])

    scope = {
        "type": "http",
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": request.url.path,
        "raw_path": request.url.raw_path,
        "root_path": "",
        "query_string": b"",
        "headers": [(name.lower(), value) for name, value in request.headers.raw],
        "client": ("203.0.113.7", 1),
        "server": ("test", 80),
    }
    await app(scope, receive, send)
    return received


async def test_a_reader_that_takes_nothing_loses_its_place(client, monkeypatch):
    await client.upload_sample(LEASE)
    monkeypatch.setattr(account_export, "STALLED_SECONDS", 0.1)
    waiting = asyncio.Event()

    async def nothing() -> None:
        waiting.set()
        await asyncio.Event().wait()

    reading = asyncio.create_task(read(client, nothing))
    await waiting.wait()
    assert len(account_export._running) == 1
    await asyncio.sleep(0.4)
    assert not account_export._running
    reading.cancel()  # the connection itself ends when the browser goes


async def test_a_slow_reader_that_goes_on_gets_everything(client, monkeypatch):
    await client.upload_sample(LEASE)
    monkeypatch.setattr(account_export, "STALLED_SECONDS", 0.2)
    pieces = 0

    async def slowly() -> None:
        nonlocal pieces
        pieces += 1
        await asyncio.sleep(0.05)

    received = await read(client, slowly)
    assert pieces * 0.05 > 0.2  # longer than a pause may be
    assert received > (SAMPLES / LEASE).stat().st_size
    assert not account_export._running


def test_the_longest_download_fits_a_slow_phone_line_and_no_more():
    def minutes(*megabytes: int) -> float:
        files = [Document(size=size * 1024 * 1024) for size in megabytes]
        return account_export.longest_seconds(files) / 60

    everything = [10] * 20  # as many and as large files as someone may have
    at_two_megabits = 200 * 1024 * 1024 * 8 / 2_000_000 / 60
    assert at_two_megabits < minutes(*everything) < 20
    assert minutes(1, 2) < 5


async def test_names_are_unique_and_stay_in_their_folder(client):
    names = [
        "Miete März.pdf",
        "miete märz.pdf",
        "../../etc/passwd.txt",
        "किराया समझौता.md",
        "CON.md",
    ]
    for number, name in enumerate(names):
        suffix = name[name.rfind(".") :]
        body = SAMPLES.joinpath(LEASE).read_bytes() + b"%%%d" % number
        data = body if suffix == ".pdf" else f"File number {number}".encode()
        document = await client.upload(f"{number}{suffix}", data, process=False)
        await rename(Document, document.json()["id"], name=name)
    for name in ("Rent", "rent", "../up"):
        project = (await client.post("/projects", json={"name": "x"})).json()["id"]
        await rename(Project, project, name=name)
        await client.post("/threads", json={"title": "Same", "project_id": project})
    for title in ("Same", "SAME", "..", "a/b\\c: d?", "x" * 300, "🙂" * 90):
        await rename(Thread, await client.thread(), title=title)

    archive = await export(client)
    paths = archive.namelist()
    assert set(paths) >= {
        "files/Miete März.pdf",
        "files/miete märz (2).pdf",
        "files/etc passwd.txt",
        "files/किराया समझौता.md",
        "files/_CON.md",
        "chats/Rent/Same.md",
        "chats/rent (2)/Same.md",
        "chats/up/Same.md",
        "chats/unnamed.md",
        "chats/a b c d.md",
    }
    assert len({path.casefold() for path in paths}) == len(paths)
    for path in paths:
        parts = path.split("/")
        assert ".." not in parts and "" not in parts and "\\" not in path
        assert all(len(part.encode()) <= 255 for part in parts)
        # The sign that tells every program that the name is Unicode.
        assert path.isascii() or archive.getinfo(path).flag_bits & 0x800
    assert {f["path"] for f in everything(archive)["files"]} <= set(paths)


@pytest.mark.parametrize(
    ("name", "safe"),
    [
        ("lpt1", "_lpt1"),
        ("aux.notes", "_aux.notes"),
        ("console", "console"),
        ("invoice\u202efdp.exe", "invoice fdp.exe"),
        ("line\nbreak\x00", "line break"),
        (" . ", "unnamed"),
        ("e\u0301te\u0301", "été"),
    ],
)
def test_safe_names(name, safe):
    assert safe_name(name) == safe


async def test_only_one_file_is_in_memory_at_a_time(client, monkeypatch):
    for number in range(3):
        words = b"%d" % number + b" words" * 100_000
        await client.upload(f"{number}.txt", words, process=False)
    in_memory, before_loading, pieces = [], [], []
    real_load, real_take = storage.load, account_export._Zip.take

    class Loaded(bytes):
        def __del__(self):
            in_memory.pop()

    async def load(key: str) -> bytes:
        before_loading.append(len(in_memory))
        data = Loaded(await real_load(key))
        in_memory.append(key)
        return data

    def take(self) -> bytes:
        pieces.append(real_take(self))
        return pieces[-1]

    monkeypatch.setattr(storage, "load", load)
    monkeypatch.setattr(account_export._Zip, "take", take)
    archive = await export(client)
    assert [n for n in archive.namelist() if n.startswith("files/")] == [
        "files/0.txt",
        "files/1.txt",
        "files/2.txt",
    ]
    assert before_loading == [0, 0, 0]
    assert max(map(len, pieces)) < account_export.PIECE
