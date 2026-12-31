"""Opening the original file, comparing two files and suggesting what to ask next."""

from app.rag import follow_ups
from tests.conftest import SAMPLES

LEASE, HANDBOOK = "rental-agreement.pdf", "fernhill-api-handbook.md"


async def test_the_original_opens_in_the_browser_and_word_is_downloaded(client):
    lease = await client.upload_sample(LEASE)
    file = await client.get(f"/documents/{lease}/file")
    assert file.content == (SAMPLES / LEASE).read_bytes()
    assert file.headers["content-type"] == "application/pdf"
    assert file.headers["content-disposition"].startswith("inline")
    # A file is data. Text that looks like a page must not become one.
    await client.upload("page.md", b"<script>alert(1)</script>")
    page = next(f for f in (await client.get("/documents")).json() if f["name"] == "page.md")
    shown = await client.get(f"/documents/{page['id']}/file")
    assert shown.headers["content-type"].startswith("text/plain")
    assert shown.headers["x-content-type-options"] == "nosniff"
    word = await client.upload_sample("biology-lecture-notes.docx")
    download = (await client.get(f"/documents/{word}/file")).headers["content-disposition"]
    assert download.startswith("attachment")


async def test_a_hindi_file_is_searched_in_hindi(client):
    text = "किराया हर महीने की पहली तारीख को देना है। देर होने पर 35 रुपये लगते हैं।"
    await client.upload("kiraya.txt", text.encode())
    answer = await client.ask("देर होने पर कितने रुपये लगते हैं?")
    assert "35" in answer.text and answer.citations[0]["quotes"][0] in text


async def test_two_files_are_compared_with_sources_from_both(client):
    await client.upload_sample(LEASE)
    await client.upload_sample(HANDBOOK)
    await client.upload_sample("biology-lecture-notes.docx")
    answer = await client.ask(f"Compare {LEASE} and {HANDBOOK} on limits and fees")
    assert answer.tools == ["list_documents", "compare_documents"]
    assert {c["document_name"] for c in answer.citations} == {LEASE, HANDBOOK}
    assert "Which two files" in (await client.ask("Compare my files")).text


async def test_a_comparison_stays_inside_the_chosen_files(client):
    lease = await client.upload_sample(LEASE)
    await client.upload_sample(HANDBOOK)
    answer = await client.ask(f"Compare {LEASE} and {HANDBOOK}", document_ids=[lease])
    assert answer.citations == []


async def test_follow_ups_come_from_the_file_and_are_written_once(client, monkeypatch):
    await client.upload_sample(LEASE)
    answer = await client.ask("How much is the late fee?")
    path = f"/chat/{answer.thread_id}/follow-ups"
    questions = (await client.post(path)).json()
    assert len(questions) == 3 and all(q.endswith("?") for q in questions)
    assert not any("rent" in q.lower().split() for q in questions)  # already asked and cited

    async def never(*_, **__):
        raise AssertionError("asked again")

    monkeypatch.setattr(follow_ups, "ask_utility", never)
    assert (await client.post(path)).json() == questions
    refused = await client.ask("What is the capital of France?")
    assert (await client.post(f"/chat/{refused.thread_id}/follow-ups")).json() == []


async def test_follow_ups_from_an_ai_are_cleaned(client, monkeypatch):
    await client.upload_sample(LEASE)
    answer = await client.ask("How much is the late fee?")

    async def utility(*_, **__):
        return ["how much is the late fee?", "  May I\n keep a dog? ", "x" * 500, ""]

    monkeypatch.setattr(follow_ups, "ask_utility", utility)
    assert (await client.post(f"/chat/{answer.thread_id}/follow-ups")).json() == [
        "May I keep a dog?"
    ]
