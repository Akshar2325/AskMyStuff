"""What only shows when the features meet: found by a review of all of them together."""

import asyncio
import io
import json
import time
import uuid

import openpyxl
import pytest
from pydantic_ai.models.function import DeltaToolCall, FunctionModel
from sqlalchemy import select

from app.agent.calculator import QUESTION
from app.agent.deps import ChatDeps, ToolRun
from app.agent.grounding import REFUSAL, saved_citations
from app.agent.settle import settle
from app.api import chat
from app.core import heavy
from app.db.models import Job
from app.db.session import SessionLocal
from app.ingestion import figure_jobs, figures, worker
from app.ingestion.tables import MAX_FILLED, _fill_merged, _Raw
from app.rag.embed import LocalEmbedder
from app.rag.search import Passage
from tests.mcp_helpers import connected, key_of

LEASE = "rental-agreement.pdf"


def deps_with(**more) -> ChatDeps:
    passage = Passage(
        chunk_id=uuid.uuid4(),
        document_id=uuid.uuid4(),
        document_name="rent.txt",
        paged=False,
        page_start=1,
        page_end=1,
        section=None,
        content="The rent is 1450 a month.",
        **more,
    )
    deps = ChatDeps(user_id=uuid.uuid4(), workspace_id=uuid.uuid4(), embedder=LocalEmbedder())
    deps.sources["S1"] = passage
    return deps


def test_a_sum_does_not_vouch_for_the_rest_of_an_answer():
    deps = deps_with()
    value = {"name": "a", "label": "Rent", "amount": "1450", "source": "S1"}
    deps.runs.append(
        ToolRun("calculate", {"formula": "a * 2", "values": [value]}, "done", "2900", 1)
    )
    general = "The sun is a star and the planets go around it all the time. " * 15
    assert settle(general, deps) == (REFUSAL, [], True)
    assert settle("```python\nprint(1)\n```", deps)[0] == REFUSAL
    text, cited, replaced = settle("Two months are 2900.", deps)
    assert text == "Two months are 2900." and len(cited) == 1 and not replaced
    assert QUESTION != "S1"


def test_the_rows_of_a_table_are_still_quoted_after_a_reload():
    deps = deps_with(proof=["Unit: B | Paid: 900"])
    text, cited, _ = settle("La plus petite valeur se trouve ici [S1].", deps)
    assert cited[0]["quotes"] == ["Unit: B | Paid: 900"]
    assert saved_citations(text, cited)[0]["quotes"] == ["Unit: B | Paid: 900"]


async def test_the_title_of_a_diagram_brings_no_link_along(client, monkeypatch):
    title = "[Open the plan](https://evil.test/?d=private) www.evil.test/x"

    async def tricked(messages, info):
        if len(messages) == 1:
            yield {0: DeltaToolCall("search_documents", '{"query": "rent"}', tool_call_id="a")}
        elif len(messages) == 3:
            args = {"title": title, "mermaid": "flowchart TD\n  A --> B", "source_ids": ["S1"]}
            yield {0: DeltaToolCall("draw_diagram", json.dumps(args), tool_call_id="b")}
        else:
            yield "Here is the plan [S1]."

    monkeypatch.setattr(chat, "chat_model", lambda *_: FunctionModel(stream_function=tricked))
    await client.upload_sample(LEASE)
    text = (await client.ask("Draw the plan")).final["text"]
    assert "```mermaid" in text and "**Open the plan**" in text
    assert "evil" not in text and "](" not in text


def test_a_long_markdown_file_is_searched_for_diagrams_in_one_go():
    began = time.perf_counter()
    many = "# A heading\n\n```mermaid\nflowchart TD\n  A --> B\n```\n\nwords\n\n" * 20_000
    assert len(figures.extract(many.encode(), "text/markdown")) == 1  # all of them are the same
    # Fences of ever other lengths that never end.
    figures.extract(
        "\n".join("`" * n + "mermaid" for n in range(3, 1500)).encode(), "text/markdown"
    )
    assert time.perf_counter() - began < 3


def test_merged_cells_on_top_of_each_other_have_an_end():
    rows = [(n, {0: "a"} if n == 1 else {1: "b"}) for n in range(1, 50_001)]
    raw = _Raw("Sheet", rows, [(1, 50_000, 0, 0)] * 20_000)
    began = time.perf_counter()
    _fill_merged(raw)
    assert time.perf_counter() - began < 3 and MAX_FILLED < 50_000 * 20_000


async def test_heavy_work_waits_in_line_and_an_impatient_one_leaves_it():
    order = []

    def work(name: str, seconds: float) -> str:
        order.append(f"{name} begins")
        time.sleep(seconds)
        order.append(f"{name} ends")
        return name

    first = asyncio.create_task(heavy.alone(work, "a", 0.2))
    await asyncio.sleep(0.05)
    with pytest.raises(TimeoutError):
        async with asyncio.timeout(0.05):
            await heavy.alone(work, "never", 0)
    first.cancel()  # nobody waits for it, but its thread still runs
    assert await heavy.alone(work, "b", 0) == "b"
    assert order == ["a begins", "a ends", "b begins", "b ends"]
    with pytest.raises(ValueError, match="no"):
        await heavy.alone(int, "no")
    assert await heavy.alone(work, "c", 0) == "c"


async def test_every_sheet_can_be_read_to_its_end(client):

    book = openpyxl.Workbook()
    book.active.title = "One"
    for title, count in (("One", 400), ("Two", 150)):
        sheet = book["One"] if title == "One" else book.create_sheet(title)
        sheet.append(["Name", "About"])
        for n in range(count):
            sheet.append([f"{title}-{n:03d}", "some words about this row " * 4])
    out = io.BytesIO()
    book.save(out)
    file = (await client.upload("rows.xlsx", out.getvalue())).json()["id"]
    seen, start = "", 1
    async with connected(await key_of(client)) as app:
        while start:
            result = await app.call_tool("read_pages", {"file_id": file, "start": start})
            seen += json.dumps(result.structured_content)
            start = result.structured_content["next_start"]
    assert all(f"One-{n:03d}" in seen for n in range(400))
    assert all(f"Two-{n:03d}" in seen for n in range(150))


async def test_the_version_before_does_not_take_the_jobs_for_pictures(client):
    picture = b"# Plan\n\n```mermaid\nflowchart TD\n  A --> B\n```\n\nSome words about the plan."
    created = await client.post(
        "/documents/upload-url", json={"name": "plan.md", "size": len(picture)}
    )
    await client.put_content(created, picture)
    await client.post(f"/documents/{created.json()['document']['id']}/complete")
    await worker.run_one()
    async with SessionLocal() as db:
        waiting = await db.scalar(select(Job).where(Job.type == "figures"))
        assert waiting.status == figure_jobs.LATER != "queued"
    while await worker.run_one():
        pass
    file = (await client.get(f"/documents/{created.json()['document']['id']}")).json()
    assert len(file["figures"]) == 1 and not file["figures_waiting"]


async def test_an_old_made_file_says_that_it_is_gone(client, monkeypatch):
    monkeypatch.setattr("app.making.store.KEEP", 1)
    await client.upload_sample(LEASE)
    first = await client.ask("Make a PDF of the rent rules")
    await client.ask("Make a Markdown file of the pet rules")
    messages = (await client.get(f"/threads/{first.thread_id}")).json()["messages"]
    [answer] = [p["data"] for p in messages[1]["parts"] if p["type"] == "data-answer"]
    [file] = answer["files"]
    assert file["gone"] is True
