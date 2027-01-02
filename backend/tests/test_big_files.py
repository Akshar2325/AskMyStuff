"""Books: they go on where the AI's quota stopped them, and answers see the whole book."""

import pytest
from fpdf import FPDF
from sqlalchemy import func, select, update

from app.db.models import Chunk, Document, Job
from app.db.session import SessionLocal
from app.ingestion import worker
from app.ingestion.chunk import shorten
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


async def rows(*columns):
    async with SessionLocal() as db:
        return (await db.execute(select(*columns).order_by(columns[0]))).all()


async def test_a_book_goes_on_where_the_quota_stopped_it(client, ai):
    await client.upload("book.md", book(130), process=False)
    for _ in range(4):  # more often than a file may fail, but each time it gets further
        ai.left = 1
        await again()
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
    document = (await client.upload("book.md", book(3))).json()
    before = await rows(Chunk.id)
    await client.post(f"/documents/{document['id']}/retry")
    while await worker.run_one():
        pass
    assert await rows(Chunk.id) == before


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
    await client.upload("scan.pdf", bytes(pdf.output()), process=False)
    await again()
    assert len(asked) == 3 and (await rows(Document.scans))[0][0]["2"] == "Scanned words 2"
    ai.left = 9
    await again()
    [(status, error, scans)] = await rows(Document.status, Document.error, Document.scans)
    assert len(asked) == 3 and status == "ready" and scans is None
    assert error == "2 scanned page(s) could not be read."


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
    assert "Number 0." in text and "Number 16" in text
    assert len(passages) == 12 and passages[-1].page_start > passages[0].page_start


def node(title: str, *children: dict) -> dict:
    return {"title": title, "page_start": 1, "page_end": 1, "children": list(children)}


def test_a_long_outline_loses_its_smallest_headings_first():
    tree = [node(f"{n}", *(node(f"{n}.{m}") for m in range(9))) for n in range(20)]
    assert shorten(tree, 200) == tree
    short = shorten(tree, 100)
    assert [n["title"] for n in short] == [str(n) for n in range(20)]
    assert all(n["children"] == [] for n in short) and tree[0]["children"]
    flat = shorten([node(str(n)) for n in range(1000)], 10)
    assert len(flat) == 10 and flat[0]["title"] == "0" and flat[-1]["title"] == "900"
