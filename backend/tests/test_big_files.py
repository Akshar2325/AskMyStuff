"""Books: they go on where the AI's quota stopped them, and answers see the whole book."""

from types import SimpleNamespace

import pytest
from fpdf import FPDF
from pydantic_ai.exceptions import ModelHTTPError
from pydantic_ai.messages import ModelResponse, TextPart
from pydantic_ai.models.function import FunctionModel
from sqlalchemy import func, select, update

from app.agent import models
from app.db.models import Chunk, Document, Job
from app.db.session import SessionLocal
from app.ingestion import worker
from app.ingestion.chunk import make_tree, shorten
from app.ingestion.parse import Block
from app.rag import summary
from app.rag.embed import LocalEmbedder

WORDS = "The river guide walks along the bank and counts the boats near the old mill. " * 30


class Limited(LocalEmbedder):
    """An AI with a quota: it takes so many batches, then it refuses."""

    def __init__(self):
        self.left = 0
        self.texts: list[str] = []

    async def embed_documents(self, title, texts):
        if self.left == 0:
            raise ConnectionError("quota")
        self.left -= 1
        self.texts += texts
        return await super().embed_documents(title, texts)


@pytest.fixture
def ai(monkeypatch):
    ai = Limited()
    monkeypatch.setattr(worker, "get_embedder", lambda: ai)
    return ai


def book(chapters: int) -> bytes:
    return "\n\n".join(f"# Chapter {n}\n\nNumber {n}. {WORDS}" for n in range(chapters)).encode()


async def again() -> bool:
    """One more try, without the wait before it."""
    async with SessionLocal() as db:
        await db.execute(update(Job).values(run_after=func.now()))
        await db.commit()
    return await worker.run_one()


def told(caplog) -> list[str]:
    """The errors that the alerts get to see since the last time."""
    errors = [r.exc_info[1] if r.exc_info else getattr(r, "cause", None) for r in caplog.records]
    caplog.clear()
    return [type(error).__name__ for error in errors if error]


async def rows(*columns):
    async with SessionLocal() as db:
        return (await db.execute(select(*columns).order_by(columns[0]))).all()


async def test_a_book_goes_on_where_the_quota_stopped_it(client, ai, caplog):
    await client.upload("book.md", book(130), process=False)
    for _ in range(4):  # more often than a file may fail, but each time it gets further
        ai.left = 1
        await again()
    assert told(caplog) == ["ConnectionError"] * 2  # once for each stop
    [(status, error)] = await rows(Document.status, Document.error)
    assert (status, error) == ("ready", None)
    assert len(ai.texts) == len(set(ai.texts))  # nothing was asked twice
    saved = await rows(Chunk.seq, Chunk.content)
    assert [seq for seq, _ in saved] == list(range(len(saved))) and len(saved) == len(ai.texts)
    assert "Number 0." in saved[0][1] and "Number 129." in saved[-1][1]


async def test_a_book_that_gets_no_further_fails_and_retry_goes_on(client, ai):
    ai.left = 1
    document = (await client.upload("book.md", book(60), process=False)).json()
    for _ in range(4):
        await again()
    assert (await rows(Document.status))[0][0] == "failed"
    assert not (await client.ask("How many boats are near the old mill?")).citations
    ai.left = 9
    assert (await client.post(f"/documents/{document['id']}/retry")).status_code == 202
    await worker.run_one()
    assert (await rows(Document.status))[0][0] == "ready"
    assert len(ai.texts) == len(set(ai.texts))


async def test_processing_again_keeps_the_passages_that_answers_point_to(client):
    data = ("# Repeated\n\nThe same passage.\n\n" * 2).encode()
    document = (await client.upload("book.md", data)).json()
    positions = (Chunk.id, Chunk.seq, Chunk.page_start, Chunk.page_end)
    before = await rows(*positions)
    assert len(before) == 2
    await client.post(f"/documents/{document['id']}/retry")
    while await worker.run_one():
        pass
    assert await rows(*positions) == before


async def test_failed_first_embedding_keeps_old_passages(client, ai):
    ai.left = 1
    document = (await client.upload("book.md", book(3))).json()
    async with SessionLocal() as db:
        await db.execute(update(Chunk).values(embed_model="old-model"))
        await db.commit()
    before = await rows(Chunk.id, Chunk.content)
    assert before
    assert (await client.post(f"/documents/{document['id']}/retry")).status_code == 202
    await worker.run_one()
    assert (await rows(Job.status, Job.error))[0] == (worker.QUEUED, "ConnectionError")
    assert await rows(Chunk.id, Chunk.content) == before

    ai.left = 1
    await again()
    after = await rows(Chunk.id, Chunk.content)
    assert len(after) == len(before)
    assert {row[0] for row in after}.isdisjoint(row[0] for row in before)


async def test_scanned_pages_are_read_once_and_only_so_many(client, ai, monkeypatch):
    asked = []

    async def read(*_, **__):
        asked.append(1)
        return f"Scanned words {len(asked)}"

    monkeypatch.setattr(worker, "ask_utility", read)
    monkeypatch.setattr(worker, "MAX_SCANNED_PAGES", 3)
    monkeypatch.setattr(type(worker.get_settings()), "ai_mode", "gemini")
    pdf = FPDF()
    for _ in range(5):
        pdf.add_page()
        pdf.line(10, 10, 90, 90)
    await client.upload("scan.pdf", bytes(pdf.output()), process=False)
    await again()
    assert len(asked) == 3 and (await rows(Document.scans))[0][0]["2"] == "Scanned words 2"
    ai.left = 9
    await again()
    [(status, error, scans)] = await rows(Document.status, Document.error, Document.scans)
    assert len(asked) == 3 and status == "ready" and scans is None
    assert error == "2 scanned page(s) could not be read."


async def test_scans_resume_after_quota_without_reading_saved_pages_again(
    client, ai, monkeypatch, caplog
):
    class Reader:
        async def run(self, _):
            if not allowed:
                raise ModelHTTPError(429, "scan-model")
            return SimpleNamespace(output=allowed.pop(0))

    monkeypatch.setattr(models, "_one", lambda _: None)
    monkeypatch.setattr(models, "Agent", lambda *_, **__: Reader())
    monkeypatch.setattr(type(worker.get_settings()), "ai_mode", "gemini")
    pdf = FPDF()
    for _ in range(3):
        pdf.add_page()
        pdf.line(10, 10, 90, 90)
    await client.upload("scan.pdf", bytes(pdf.output()), process=False)

    allowed = ["Words on page one"]
    await again()
    assert await rows(Document.scans) == [({"1": "Words on page one"},)]
    assert await rows(Job.status, Job.attempts) == [(worker.QUEUED, 0)]
    assert told(caplog) == ["ModelHTTPError"]

    await again()
    assert await rows(Job.status, Job.attempts) == [(worker.QUEUED, 1)]
    assert told(caplog) == ["ModelHTTPError"]

    allowed = ["Words on page two", "Words on page three"]
    ai.left = 1
    await again()
    assert await rows(Document.status, Document.error, Document.scans) == [("ready", None, None)]
    [(content,)] = await rows(Chunk.content)
    assert content.split("\n\n") == [
        "Words on page one",
        "Words on page two",
        "Words on page three",
    ]


async def test_an_empty_page_is_not_a_scan_that_failed(client, monkeypatch, caplog):
    """The model is real up to its answer: an answer without text is an error there."""
    asked = []

    def answer(messages, _):
        asked.append(messages)
        return ModelResponse(parts=[TextPart("[blank]" if "[blank]" in str(messages) else "")])

    monkeypatch.setattr(models, "_one", lambda _: FunctionModel(answer))
    monkeypatch.setattr(type(worker.get_settings()), "ai_mode", "gemini")
    pdf = FPDF()
    pdf.set_font("Helvetica", size=12)
    pdf.add_page()
    pdf.cell(text="The book begins here.")
    pdf.add_page()  # nothing at all
    pdf.add_page()
    pdf.line(10, 10, 90, 90)  # a drawing without text
    await client.upload("book.pdf", bytes(pdf.output()), process=False)
    await again()
    assert await rows(Document.status, Document.error) == [("ready", None)]
    assert len(asked) == 1 and told(caplog) == []


async def test_the_summary_of_a_book_is_about_all_of_it(client, monkeypatch):
    seen = []

    async def write(task, text, **_):
        seen.append((task, text))
        return "A summary."

    monkeypatch.setattr(summary, "ask_utility", write)
    await client.upload("book.md", book(170))
    async with SessionLocal() as db:
        document = await db.scalar(select(Document))
        assert await summary.get_summary(db, document) == "A summary."
        passages = await summary.key_passages(db, document.workspace_id, document.id)
    [(task, text)] = seen
    assert "all over it" in task and len(text) <= summary.MAX_SUMMARY_INPUT
    assert "Number 0." in text and "Number 160." in text
    assert len(passages) == 12 and passages[-1].page_start > passages[0].page_start


async def test_a_text_that_just_fits_is_summarized_whole(client, monkeypatch):
    seen = []

    async def write(task, text, **_):
        seen.append((task, text))

    monkeypatch.setattr(summary, "ask_utility", write)
    await client.upload("book.md", book(3))
    async with SessionLocal() as db:
        document = await db.scalar(select(Document))
        whole = "\n\n".join(await db.scalars(select(Chunk.content).order_by(Chunk.seq)))
        monkeypatch.setattr(summary, "MAX_SUMMARY_INPUT", len(whole))
        await summary.get_summary(db, document)
    [(task, text)] = seen
    assert text == whole and "all over it" not in task


def node(title: str, *children: dict) -> dict:
    return {"title": title, "page_start": 1, "page_end": 1, "children": list(children)}


def test_a_long_outline_loses_its_smallest_headings_first():
    tree = [node(f"{n}", *(node(f"{n}.{m}") for m in range(9))) for n in range(20)]
    assert shorten(tree, 200) == tree
    short = shorten(tree, 100)
    assert [n["title"] for n in short] == [str(n) for n in range(20)]
    assert all(n["children"] == [] for n in short) and tree[0]["children"]
    flat = make_tree([Block(str(n), n, level=1) for n in range(1, 701)], 700)
    sampled = shorten(flat, 300)
    assert len(sampled) == 300 and sampled[0]["page_start"] == 1
    assert sampled[-1]["title"] == "700" and sampled[-1]["page_end"] == 700
