"""PowerPoint, photos and web pages, the pictures inside files, and who may see them."""

import base64
import io
import json
import zipfile

import docx
import pytest
from fpdf import FPDF
from PIL import Image
from sqlalchemy import func, select

from app.agent import models
from app.api import documents
from app.core.config import get_settings
from app.db.models import Chunk, Document, Figure, Job
from app.db.session import SessionLocal
from app.ingestion import figure_jobs, worker
from app.ingestion.figures import extract
from app.ingestion.images import clean
from app.ingestion.parse import DOCX, HTML, MD, PDF, PPTX, UnreadableFile, parse
from app.rag.search import SHOWS
from tests.office import as_bytes, deck, handbook, picture, saved


@pytest.fixture
def ai(monkeypatch):
    """An AI that says one fixed thing about each picture, or what the test wants."""
    asked = []

    async def answer(instructions, content, output_type=str, seconds=60):
        asked.append(content)
        if ai_says.get("text", "") is None:
            return None
        if output_type is str:
            return ai_says.get("text", f"PHARMACY\nTotal 480\n{SHOWS}A receipt on a table.")
        count = sum(isinstance(part, str) for part in content)
        return ["A drawing of a pump with a blue handle."] * count

    ai_says: dict = {}
    monkeypatch.setattr(figure_jobs, "ask_utility", answer)
    monkeypatch.setattr(type(get_settings()), "ai_mode", property(lambda self: ai_says["mode"]))
    ai_says["mode"] = "gemini"
    from app.rag import embed

    local = embed.LocalEmbedder()
    for module in (worker, figure_jobs):
        monkeypatch.setattr(module, "get_embedder", lambda: local)
    return asked, ai_says


def test_slides_are_pages():
    parsed = parse(deck(), PPTX, 200)
    assert parsed.paged and parsed.page_count == 3
    titles = [(b.text, b.page) for b in parsed.blocks if b.level]
    assert titles == [("Roof repair", 1), ("Costs", 2), ("Figure 1: The broken tile", 3)]
    text = "\n".join(b.text for b in parsed.blocks)
    for line in (
        "The scaffold stays for nine days.",
        "Speaker notes: Tell the tenants two weeks before.",
        "Tiles | 4,200",
        "2026 | Repairs: 4200",
    ):
        assert line in text
    with pytest.raises(UnreadableFile, match="has 3 slides"):
        parse(deck(), PPTX, 2)


def test_a_web_page_is_text_and_nothing_else():
    page = b"""<html><head><title>House rules</title><script>steal()</script></head><body><h2>Noise</h2>
    <p>Quiet hours begin at ten.</p><img src="https://example.com/track.png"></body></html>"""
    blocks = parse(page, HTML, 200).blocks
    assert [b.text for b in blocks] == ["House rules", "Noise", "Quiet hours begin at ten."]


def test_figures_of_a_pdf_without_logos_and_tables():
    photo, diagram = extract(handbook(), PDF)
    assert (photo.page, photo.caption) == (1, "Figure 1: The red valve under the boiler")
    assert (diagram.page, diagram.caption) == (2, None)
    assert diagram.around.startswith("Open valve Press start Wait")
    shape = Image.open(io.BytesIO(diagram.picture.data))
    assert shape.format == "WEBP" and shape.width > 3 * shape.height


def test_a_scanned_page_is_no_figure():
    pdf = FPDF()
    pdf.add_page()
    pdf.image(io.BytesIO(as_bytes(picture((600, 800)))), x=20, y=20, w=170)
    assert extract(bytes(pdf.output()), PDF) == []


def test_figures_of_word_and_powerpoint():
    document = docx.Document()
    document.add_heading("Pump", 1)
    document.add_picture(io.BytesIO(as_bytes(picture(color="teal"))))
    document.add_paragraph("Figure 2: The pump from the side")
    document.add_picture(io.BytesIO(as_bytes(Image.new("RGB", (20, 20), "red"))))  # an icon
    [pump] = extract(saved(document), DOCX)
    assert pump.caption == "Figure 2: The pump from the side" and pump.page is None
    [tile] = extract(deck(), PPTX)
    assert (tile.page, tile.caption) == (3, "Figure 1: The broken tile")


def test_diagrams_and_pictures_in_markdown():
    inside = base64.b64encode(as_bytes(picture())).decode()
    text = f"""# Payments

```mermaid
flowchart LR
  Order --> Paid
```

![The office](data:image/png;base64,{inside})
![Far away](https://example.com/a.png)
"""
    diagram, office = extract(text.encode(), MD)
    assert diagram.mermaid == "flowchart LR\n  Order --> Paid" and diagram.caption == "Payments"
    assert office.caption == "The office" and office.picture
    assert inside[:50] not in "".join(b.text for b in parse(text.encode(), MD, 200).blocks)


def test_photos_are_upright_small_and_keep_no_place():
    exif = Image.Exif()
    exif[0x0112] = 6  # lies on its side
    exif.get_ifd(0x8825)[2] = (23.0, 1.0, 2.0)
    found = clean(as_bytes(picture((3000, 1500)), "JPEG", exif=exif))
    assert (found.width, found.height) == (800, 1600)
    assert not Image.open(io.BytesIO(found.data)).getexif()
    clear = Image.new("RGBA", (200, 200), (0, 0, 0, 0))
    assert Image.open(io.BytesIO(clean(as_bytes(clear)).data)).getpixel((5, 5)) == (255, 255, 255)
    with pytest.raises(UnreadableFile, match="too many pixels"):
        clean(as_bytes(Image.new("RGB", (6000, 3000))))
    with pytest.raises(UnreadableFile, match="damaged"):
        clean(b"\x89PNG\r\n\x1a\n nothing")


async def test_a_photo_needs_an_ai(client):
    document = (await client.upload("receipt.png", as_bytes(picture()))).json()["id"]
    found = (await client.get(f"/documents/{document}")).json()
    assert found["status"] == "failed"
    assert found["error"] == "Reading photos needs a Gemini API key."


async def test_a_photo_is_read_and_shown_with_the_answer(client, ai):
    _, says = ai
    # Saved with the wrong ending, as phones and websites do.
    done = await client.upload("receipt.png", as_bytes(picture(), "JPEG"))
    document = done.json()
    assert document["mime"] == "image/jpeg"
    says["mode"] = "offline"  # for the answer
    answer = await client.ask("What is the total at the pharmacy?")
    [cited] = answer.citations
    assert cited["quotes"] == ["Total 480"] or "480" in " ".join(cited["quotes"])
    assert cited["figure"]["width"] == 640 and cited["figure"]["caption"] is None
    # What the AI saw is no line of the file, so it is not quoted as one.
    seen = await client.ask("Is there a receipt on a table?")
    assert all("receipt on a table" not in " ".join(c["quotes"]) for c in seen.citations)

    shown = await client.get(f"/documents/{document['id']}/file")
    assert shown.headers["content-type"] == "image/webp"
    assert shown.headers["content-disposition"].startswith("inline")
    assert Image.open(io.BytesIO(shown.content)).size == (640, 420)


async def test_a_photo_the_ai_cannot_read_says_so(client, ai):
    ai[1]["text"] = None
    document = (await client.upload("a.webp", as_bytes(picture(), "WEBP"))).json()["id"]
    found = (await client.get(f"/documents/{document}")).json()
    assert "could not be read right now" in found["error"]


async def test_pictures_come_after_the_text_and_new_files_go_first(client):
    first = (await client.upload("boiler.pdf", handbook(), process=False)).json()["id"]
    assert await worker.run_one()
    found = (await client.get(f"/documents/{first}")).json()
    assert found["status"] == "ready" and found["figures"] == [] and found["figures_waiting"]
    second = (await client.upload("notes.md", b"# Notes\n\nTea at four.", process=False)).json()
    assert await worker.run_one()
    assert (await client.get(f"/documents/{second['id']}")).json()["status"] == "ready"
    while await worker.run_one():
        pass
    found = (await client.get(f"/documents/{first}")).json()
    assert [figure["page"] for figure in found["figures"]] == [1, 2]
    assert found["figures_waiting"] is False


async def test_a_cited_picture_comes_with_the_answer_but_not_with_a_shared_copy(client):
    await client.upload("boiler.pdf", handbook())
    answer = await client.ask("Where is the red valve?")
    cited = next(c for c in answer.citations if c.get("figure"))
    assert cited["page_start"] == 1 and "red valve" in cited["quotes"][0]
    assert cited["figure"]["caption"] == "Figure 1: The red valve under the boiler"
    url = f"/documents/{cited['document_id']}/figures/{cited['figure']['id']}"
    image = await client.get(url)
    assert image.headers["content-type"] == "image/webp"
    assert image.headers["cache-control"] == "private, no-cache"
    assert image.headers["x-content-type-options"] == "nosniff"
    again = await client.get(url, headers={"If-None-Match": f"W/{image.headers['etag']}"})
    assert again.status_code == 304 and not again.content

    shared = (await client.put(f"/threads/{answer.thread_id}/share")).json()
    copy = await client.get(f"/shares/{shared['url'].rsplit('/', 1)[-1]}")
    assert "red valve" in copy.text
    assert "figure" not in copy.json()["messages"][1]["sources"][0]
    assert cited["figure"]["id"] not in copy.text


async def test_only_the_owner_sees_a_picture(client, make_client):
    document = (await client.upload("boiler.pdf", handbook())).json()["id"]
    figure = (await client.get(f"/documents/{document}")).json()["figures"][0]["id"]
    stranger = await make_client()
    own = (await stranger.upload("notes.md", b"# Mine\n\nText.")).json()["id"]
    for path in (f"{document}/figures/{figure}", f"{own}/figures/{figure}"):
        assert (await stranger.get(f"/documents/{path}")).status_code == 404


async def test_pictures_are_described_in_short_turns(client, ai, monkeypatch):
    asked, says = ai
    monkeypatch.setattr(figure_jobs, "IN_ONE_REQUEST", 1)
    document = (await client.upload("boiler.pdf", handbook())).json()["id"]
    assert len(asked) == 2  # one turn for each
    found = (await client.get(f"/documents/{document}")).json()
    assert found["figures"][0]["description"] == "A drawing of a pump with a blue handle."
    says["mode"] = "offline"
    answer = await client.ask("Which pump has a blue handle?")
    assert answer.citations[0]["figure"] and answer.citations[0]["quotes"] == []


async def test_an_ai_that_never_answers_leaves_the_words_around(client, ai):
    _, says = ai
    says["text"] = None
    document = (await client.upload("boiler.pdf", handbook())).json()["id"]
    for _ in range(3):
        async with SessionLocal() as db:
            await db.execute(Job.__table__.update().values(run_after=func.now()))
            await db.commit()
        while await worker.run_one():
            pass
    found = (await client.get(f"/documents/{document}")).json()
    assert found["figures_waiting"] is False and found["figures"][0]["description"] is None
    async with SessionLocal() as db:
        texts = list(await db.scalars(select(Chunk.content).where(Chunk.figure.is_not(None))))
    assert "Figure 1: The red valve under the boiler" in texts


async def test_reading_again_and_deleting_leave_nothing_behind(client):
    document = (await client.upload("boiler.pdf", handbook())).json()["id"]
    before = (await client.get(f"/documents/{document}")).json()["figures"]
    stored = lambda: sorted(p.name for p in get_settings().storage_dir.rglob("*.webp"))  # noqa: E731
    assert len(stored()) == 2
    await client.post(f"/documents/{document}/retry")
    while await worker.run_one():
        pass
    # The same picture keeps its address, so older answers still show it.
    assert (await client.get(f"/documents/{document}")).json()["figures"] == before
    async with SessionLocal() as db:
        assert await db.scalar(select(func.count()).select_from(Figure)) == 2
    assert (await client.delete(f"/documents/{document}")).status_code == 204
    assert stored() == []

    await client.upload("boiler.pdf", handbook())
    assert len(stored()) == 2
    gone = await client.request("DELETE", "/account", json={"password": "correct horse"})
    assert gone.status_code == 204 and stored() == []


async def test_the_download_of_all_data_says_what_the_pictures_are(client):
    await client.upload("boiler.pdf", handbook())
    response = await client.get("/account/export")
    data = json.loads(zipfile.ZipFile(io.BytesIO(response.content)).read("data.json"))
    assert data["files"][0]["pictures"] == [
        {"page": 1, "caption": "Figure 1: The red valve under the boiler", "description": None},
        {"page": 2, "caption": None, "description": None},
    ]


async def test_a_diagram_in_a_note_is_cited_in_its_section(client):
    note = b"# Payments\n\n## Order\n\n```mermaid\nflowchart LR\n  Basket --> Warehouse\n```\n"
    await client.upload("note.md", note)
    answer = await client.ask("Where does the basket go in the warehouse flowchart?")
    cited = next(c for c in answer.citations if c.get("figure"))
    assert cited["section"] == "Payments > Order"
    assert "Basket --> Warehouse" in cited["figure"]["mermaid"]


async def test_no_uploaded_page_ever_runs_here(client):
    page = b"<html><body><h1>Hi</h1><script>alert(1)</script></body></html>"
    document = (await client.upload("page.html", page)).json()["id"]
    file = await client.get(f"/documents/{document}/file")
    assert file.headers["content-type"] == "application/octet-stream"
    assert file.headers["content-disposition"].startswith("attachment")
    assert not any("html" in kind or "svg" in kind for kind in documents.SHOWN.values())
    refused = await client.upload("drawing.svg", b"<svg onload='alert(1)'/>")
    assert refused.status_code == 415 and refused.json()["error"]["code"] == "bad_type"


async def test_slides_are_cited_by_their_number(client):
    await client.upload("roof.pptx", deck())
    answer = await client.ask("How many days does the scaffold stay?")
    assert "nine days" in answer.text
    assert (answer.citations[0]["page_start"], answer.citations[0]["section"]) == (1, "Roof repair")


async def test_a_file_that_was_deleted_meanwhile_gets_no_pictures(client):
    document = (await client.upload("boiler.pdf", handbook(), process=False)).json()["id"]
    assert await worker.run_one()
    async with SessionLocal() as db:
        found = await db.scalar(select(Document))
    await client.delete(f"/documents/{document}")
    await figure_jobs.take_out(found.id)
    assert not list(get_settings().storage_dir.rglob("*.webp"))


def test_offline_is_the_mode_of_these_tests():
    assert get_settings().ai_mode == "offline" and models.chat_models() == []
