"""Diagrams and files that the AI makes: from passages only, safe, and gone with their chat."""

import csv
import io
import uuid
import zipfile

import docx
import pypdfium2 as pdfium
import pytest
from pydantic_ai.models.function import DeltaToolCall, FunctionModel

from app.api import chat
from app.core.errors import AppError
from app.db.models import MadeFile
from app.db.session import SessionLocal
from app.making import diagrams, service, store
from app.rag.search import Passage

LEASE = "rental-agreement.pdf"
FLOW = 'flowchart TD\n  A["Rent due"] --> B{"Paid?"}\n  B -->|No| C["Fee of 35"]'


def passage(name: str = LEASE, page: int = 1, section: str | None = "Terms > 3. Rent") -> Passage:
    return Passage(
        chunk_id=uuid.uuid4(),
        document_id=uuid.uuid4(),
        document_name=name,
        paged=True,
        page_start=page,
        page_end=page,
        section=section,
        content="The rent is 1,450 a month.",
    )


SOURCES = {"S1": passage(), "S4": passage("kiraya.pdf", 2, None)}
CONTENT = f"""The rent is **1,450** a month [S4]. It is due on the first day [S1, S9].

- one [S1]
  - inside

| Item | Amount | Source |
|---|---|---|
| Rent | 1,450 | [S1] |
| =HYPERLINK("x") | -5 | [S4] |

#read("/etc/passwd") किराया ભાડું 租金 家賃

```mermaid
{FLOW}
```
"""


def make(kind: str, content: str = CONTENT, **more) -> tuple[str, bytes]:
    file = service.NewFile(
        title="Rent / notes", format=kind, language="en", content=content, **more
    )
    [entry] = service.check([file], SOURCES)
    return entry["name"], service.render(entry["name"], [entry])


def refused(run) -> str:
    with pytest.raises(AppError) as error:
        run()
    return error.value.values["hint"]


# --- diagrams


@pytest.mark.parametrize(
    "source",
    [
        FLOW,
        f"```mermaid\n{FLOW}\n```",
        'pie\n  "Rent" : 60\n  "Food" : 40',
        "mindmap\n  root((Cell))\n    Energy",
    ],
)
def test_a_good_diagram_is_kept(source):
    assert "```" not in diagrams.check(source)
    assert diagrams.as_svg(diagrams.check(source)).startswith("<svg")


@pytest.mark.parametrize(
    ("source", "hint"),
    [
        ("", "at most"),
        ("flowchart TD\n" + "A-->B\n" * 1000, "at most"),
        ("print('hi')", "Start with"),
        ("flowchart TD\n  A[foo (x)] --> ", "double quotes"),
        ('flowchart TD\n  A-->B\n  click A "https://evil.test"', "links"),
        ("%%{init: {'securityLevel':'loose'}}%%\nflowchart TD\n  A-->B", "settings"),
        ("---\nconfig:\n  theme: dark\n---\nflowchart TD\n  A-->B", "front matter"),
        ('flowchart TD\n  A["Rent [S1]"] --> B', "source ids"),
    ],
)
def test_a_bad_diagram_says_what_is_wrong(source, hint):
    assert hint in refused(lambda: diagrams.check(source))


async def test_a_diagram_stands_under_the_answer_with_its_sources(client, anonymous):
    await client.upload_sample(LEASE)
    answer = await client.ask("Draw a diagram of the rent rules")
    assert answer.tools == ["search_documents", "draw_diagram"]
    assert "```mermaid\nflowchart TD" in answer.final["text"] and answer.citations
    saved = (await client.get(f"/threads/{answer.thread_id}")).json()["messages"][1]
    step = next(p for p in saved["parts"] if p["type"] == "tool-draw_diagram")
    assert set(step["input"]) == {"title"}  # its code is in the answer already
    # It is part of the finished answer, so the copy behind a link has it too.
    link = (await client.put(f"/threads/{answer.thread_id}/share")).json()["url"]
    copy = (await anonymous.get(f"/shares/{link.split('/')[-1]}")).json()
    assert "```mermaid" in copy["messages"][1]["text"]


async def test_a_diagram_needs_a_source_of_this_turn(client, monkeypatch):
    async def draws_at_once(messages, info):
        if len(messages) == 1:
            args = f'{{"title": "T", "mermaid": {__import__("json").dumps(FLOW)}, "source_ids": ["S1"]}}'
            yield {0: DeltaToolCall("draw_diagram", args, tool_call_id="d1")}
        else:
            yield "Here it is."

    monkeypatch.setattr(chat, "chat_model", lambda *_: FunctionModel(stream_function=draws_at_once))
    answer = await client.ask("Draw the water cycle")
    assert "mermaid" not in answer.final["text"]
    details = [c["data"] for c in answer.chunks if c["type"] == "data-tool"]
    assert details[0]["status"] == "failed"
    assert details[0]["preview"] == "This diagram could not be drawn."


# --- files


def test_a_pdf_has_the_words_the_sources_and_nothing_of_the_server():
    name, data = make("pdf")
    assert name == "Rent notes.pdf"
    pdf = pdfium.PdfDocument(data)
    text = "".join(page.get_textpage().get_text_range() for page in pdf)
    assert "The rent is 1,450 a month" in text and "Rent due" in text
    assert "rental-agreement.pdf, page 1, 3. Rent" in text and "S1" not in text
    assert '#read("/etc/passwd")' in text and "root:" not in text


def test_a_word_file_opens_and_has_the_picture():
    file = docx.Document(io.BytesIO(make("docx")[1]))
    text = "\n".join(p.text for p in file.paragraphs)
    assert "The rent is 1,450 a month[1]" in text and "[2] rental-agreement.pdf, page 1" in text
    assert len(file.inline_shapes) == 1 and file.tables[0].cell(1, 1).text == "1,450"


def test_text_and_markdown_name_their_sources():
    text = make("txt")[1].decode()
    assert "The rent is 1,450 a month[1]." in text and "[1] kiraya.pdf, page 2" in text
    assert "**" not in text
    markdown = make("md")[1].decode()
    assert markdown.startswith("# Rent / notes\n") and "a month[^1]." in markdown
    assert "[^2]: rental-agreement.pdf, page 1, 3. Rent" in markdown


def test_a_table_file_has_real_numbers_and_no_formulas():
    rows = list(csv.reader(io.StringIO(make("csv")[1].decode("utf-8-sig"))))
    assert rows[1] == ["Rent", "1,450", "rental-agreement.pdf, page 1, 3. Rent"]
    assert rows[2][:2] == ['\'=HYPERLINK("x")', "-5"]
    book = zipfile.ZipFile(io.BytesIO(make("xlsx")[1]))
    sheet = book.read("xl/worksheets/sheet1.xml").decode()
    assert "<v>1450</v>" in sheet and "<f>" not in sheet and "hyperlink" not in sheet.lower()
    assert "Markdown table" in refused(lambda: make("xlsx", "Only words [S1]."))


def test_a_file_without_a_source_of_this_turn_is_refused():
    assert "cites no passage" in refused(lambda: make("pdf", "The rent is 1,450 a month."))
    assert "cites no passage" in refused(lambda: make("pdf", "The rent is 1,450 a month [S7]."))
    assert "characters" in refused(lambda: make("pdf", "word [S1] " * 7000))
    many = [service.NewFile(title="a", format="md", language="en", content="a [S1]")] * 6
    assert "files at a time" in refused(lambda: service.check(many, SOURCES))
    assert [e["name"] for e in service.check(many[:2], SOURCES)] == ["a.md", "a 2.md"]


async def test_someone_gets_a_file_and_nobody_else_does(make_client):
    client, stranger = await make_client(), await make_client()
    await client.upload_sample(LEASE)
    answer = await client.ask("Make a PDF of the rent rules")
    assert answer.tools == ["search_documents", "create_files"]
    [file] = answer.final["files"]
    address = f"/made-files/{file['id']}"
    download = await client.get(address)
    assert download.content.startswith(b"%PDF") and len(download.content) == file["size"]
    assert download.headers["content-disposition"].startswith("attachment")
    assert download.headers["x-content-type-options"] == "nosniff"
    shown = await client.get(address, params={"view": True})
    assert shown.headers["content-disposition"].startswith("inline")
    assert (await stranger.get(address)).status_code == 404

    # Asking again makes a new one, and the old one is gone with its answer.
    body = {"thread_id": answer.thread_id, "trigger": "regenerate-message"}
    assert (await client.post("/chat", json=body)).status_code == 200
    assert (await client.get(address)).status_code == 404
    saved = (await client.get(f"/threads/{answer.thread_id}")).json()["messages"][1]["parts"]
    [again] = [p["data"] for p in saved if p["type"] == "data-file"]
    assert (await client.delete(f"/threads/{answer.thread_id}")).status_code == 204
    assert (await client.get(f"/made-files/{again['id']}")).status_code == 404


async def test_several_files_come_as_one_zip_and_old_ones_make_room(client, monkeypatch):
    await client.upload_sample(LEASE)
    first = (await client.ask("Make a zip of the rent rules")).final["files"][0]
    data = (await client.get(f"/made-files/{first['id']}")).content
    assert (
        zipfile.ZipFile(io.BytesIO(data)).namelist()
        == first["contains"]
        == ["Notes on rental-agreement.pdf"]
    )
    monkeypatch.setattr(store, "KEEP", 1)
    second = (await client.ask("Make a Markdown file of the pet rules")).final["files"][0]
    assert second["name"].endswith(".md")
    assert (await client.get(f"/made-files/{first['id']}")).status_code == 404
    async with SessionLocal() as db:
        assert await db.get(MadeFile, uuid.UUID(second["id"]))
