"""Sharing a chat by link: who may do it, what others see, and that off means off."""

import asyncio
import io
import json
import uuid
import zipfile

import pytest
from sqlalchemy import select, text, update

from app.api import chat
from app.core import logging as app_logging
from app.core.config import get_settings
from app.db.models import Message
from app.db.session import SessionLocal, engine

LEASE = "rental-agreement.pdf"
FEE = "How much is the late fee?"


def token_of(share: dict) -> str:
    base, token = share["url"].rsplit("/", 1)
    assert base == "http://localhost:3000/share"
    return token


async def shared_chat(client) -> tuple[str, str]:
    """A chat with one answer, and the token of its link."""
    await client.upload_sample(LEASE)
    answer = await client.ask(FEE)
    made = await client.put(f"/threads/{answer.thread_id}/share")
    assert made.status_code == 200, made.text
    return answer.thread_id, token_of(made.json())


async def test_a_stranger_reads_the_copy_without_an_account(client, anonymous):
    await client.upload_sample(LEASE)
    answer = await client.ask(FEE)
    made = (await client.put(f"/threads/{answer.thread_id}/share")).json()
    assert made["thread_id"] == answer.thread_id and made["outdated"] is False
    assert len(token_of(made)) == 43  # 256 random bits
    page = await anonymous.get(f"/shares/{token_of(made)}")
    assert page.status_code == 200
    assert page.headers["cache-control"] == "no-store"
    assert "noindex" in page.headers["x-robots-tag"]
    body = page.json()
    assert set(body) == {"title", "shared_at", "messages"}
    question, reply = body["messages"]
    assert question == {"role": "user", "text": FEE}
    assert set(reply) == {"role", "text", "sources"} and "[S1]" in reply["text"]
    source = reply["sources"][0]
    assert set(source) == {
        "number",
        "document_name",
        "page_start",
        "page_end",
        "section",
        "quotes",
        "weak",
    }
    assert source["document_name"] == LEASE and source["page_start"] == 1
    assert source["quotes"] and " > " not in source["section"]


async def test_nothing_private_is_in_the_copy(make_client, anonymous):
    client = await make_client("owner@example.com")
    document_id = await client.upload_sample(LEASE)
    await client.post("/memories", json={"content": "I prefer blue answers"})
    answer = await client.ask(FEE)
    rating = {"message_id": answer.final["messageId"], "rating": "down", "note": "Not good"}
    await client.post("/feedback", json=rating)
    await client.post(f"/chat/{answer.thread_id}/follow-ups")
    token = token_of((await client.put(f"/threads/{answer.thread_id}/share")).json())
    raw = (await anonymous.get(f"/shares/{token}")).text
    passage = await client.get(
        f"/documents/{document_id}/passages/{answer.citations[0]['chunk_id']}"
    )
    account = (await client.get("/account")).json()
    private = [
        document_id,
        answer.thread_id,
        answer.final["messageId"],
        answer.citations[0]["chunk_id"],
        account["id"],
        "owner@example.com",
        "Test Person",
        "blue answers",
        "Not good",
        "search_documents",
        "follow-ups",
        "latency",
        "model",
        json.dumps(passage.json()["content"])[1:-1],  # the quote is there, not the whole passage
    ]
    for word in private:
        assert word not in raw, word


async def test_only_the_owner_can_make_see_and_remove_a_link(make_client, anonymous):
    alice, bob = await make_client(), await make_client()
    thread_id, token = await shared_chat(alice)
    unshared = await alice.thread()
    for path in (f"/threads/{thread_id}/share", f"/threads/{unshared}/share"):
        for method in ("GET", "PUT", "DELETE"):
            assert (await bob.request(method, path)).status_code == 404
            assert (await anonymous.request(method, path)).status_code == 401
    for method in ("GET", "DELETE"):
        assert (await anonymous.request(method, "/shares")).status_code == 401
    assert (await bob.get("/shares")).json() == []
    assert (await bob.delete("/shares")).status_code == 204
    assert (await anonymous.get(f"/shares/{token}")).status_code == 200
    assert [s["thread_id"] for s in (await alice.get("/shares")).json()] == [thread_id]
    assert (await alice.get(f"/threads/{unshared}/share")).json() is None


async def test_the_copy_stays_as_it_was_until_it_is_updated(client, anonymous):
    thread_id, token = await shared_chat(client)
    before = (await anonymous.get(f"/shares/{token}")).json()
    await client.ask("When will I get my deposit back?", thread_id)
    await client.patch(f"/threads/{thread_id}", json={"title": "My landlord"})
    assert (await anonymous.get(f"/shares/{token}")).json() == before
    assert (await client.get(f"/threads/{thread_id}/share")).json()["outdated"] is True

    updated = (await client.put(f"/threads/{thread_id}/share")).json()
    assert token_of(updated) == token and updated["outdated"] is False
    after = (await anonymous.get(f"/shares/{token}")).json()
    assert after["title"] == "My landlord" and len(after["messages"]) == 4
    assert after["shared_at"] > before["shared_at"]
    assert (await client.get(f"/threads/{thread_id}/share")).json()["outdated"] is False
    assert len((await client.get("/shares")).json()) == 1


async def test_off_means_off_at_once_and_for_good(client, anonymous):
    thread_id, token = await shared_chat(client)
    never = await anonymous.get(f"/shares/{'x' * 43}")
    assert (await client.delete(f"/threads/{thread_id}/share")).status_code == 204
    gone = await anonymous.get(f"/shares/{token}")
    assert gone.status_code == never.status_code == 404
    assert gone.json() == never.json() and set(gone.headers) == set(never.headers)
    assert (await client.get(f"/threads/{thread_id}/share")).json() is None
    # Turning it off twice is fine. Sharing again makes a new link, and the old one stays dead.
    assert (await client.delete(f"/threads/{thread_id}/share")).status_code == 204
    again = token_of((await client.put(f"/threads/{thread_id}/share")).json())
    assert again != token
    assert (await anonymous.get(f"/shares/{token}")).status_code == 404
    assert (await client.delete("/shares")).status_code == 204
    assert (await anonymous.get(f"/shares/{again}")).status_code == 404


@pytest.mark.parametrize("what", ["chat", "project", "account"])
async def test_deleting_removes_the_link(client, anonymous, what):
    await client.upload_sample(LEASE)
    project = (await client.post("/projects", json={"name": "Flat"})).json()["id"]
    [document] = (await client.get("/documents")).json()
    await client.patch(f"/documents/{document['id']}", json={"project_id": project})
    body = {"title": "Fees", "project_id": project}
    thread_id = (await client.post("/threads", json=body)).json()["id"]
    await client.ask(FEE, thread_id)
    token = token_of((await client.put(f"/threads/{thread_id}/share")).json())
    assert (await anonymous.get(f"/shares/{token}")).status_code == 200
    if what == "chat":
        await client.delete(f"/threads/{thread_id}")
    elif what == "project":
        await client.delete(f"/projects/{project}")
    else:
        await client.request("DELETE", "/account", json={"password": "correct horse"})
    assert (await anonymous.get(f"/shares/{token}")).status_code == 404


async def test_empty_failed_and_running_chats_cannot_be_shared(client, monkeypatch):
    thread_id = await client.thread()
    empty = await client.put(f"/threads/{thread_id}/share")
    assert empty.status_code == 409 and empty.json()["error"]["code"] == "nothing_to_share"

    await client.upload_sample(LEASE)
    await client.ask(FEE, thread_id)
    monkeypatch.setitem(chat._active_turns, uuid.UUID(thread_id), None)
    running = await client.put(f"/threads/{thread_id}/share")
    assert running.status_code == 409 and running.json()["error"]["code"] == "share_too_early"


async def test_questions_without_a_finished_answer_are_left_out(client, anonymous):
    await client.upload_sample(LEASE)
    thread_id = (await client.ask(FEE)).thread_id
    await client.ask("When will I get my deposit back?", thread_id)
    failed = {"type": "data-failed", "data": {"message": "The secret reason"}}
    async with SessionLocal() as db:
        second = await db.scalar(
            select(Message).where(Message.seq == 4, Message.thread_id == thread_id)
        )
        await db.execute(
            update(Message)
            .where(Message.id == second.id)
            .values(parts=[{"type": "text", "text": "Half an ans"}, failed])
        )
        db.add(
            Message(
                thread_id=second.thread_id,
                seq=5,
                role="user",
                parts=[{"type": "text", "text": "Still there?"}],
            )
        )
        await db.commit()
    token = token_of((await client.put(f"/threads/{thread_id}/share")).json())
    page = await anonymous.get(f"/shares/{token}")
    assert [m["text"] for m in page.json()["messages"] if m["role"] == "user"] == [FEE]
    for left_out in ("secret reason", "Half an ans", "deposit back", "Still there"):
        assert left_out not in page.text


async def test_sources_are_numbered_as_people_see_them(client, anonymous):
    """Which passages were found but not used is nobody's business."""
    thread_id, _ = await shared_chat(client)
    async with SessionLocal() as db:
        answer = await db.scalar(select(Message).where(Message.role == "assistant"))
        first = answer.citations[0]
        answer.citations = [
            first | {"id": "S7", "number": 1, "section": "4. Rent > 4.2 Fees"},
            first | {"id": "S3", "number": 2, "page_start": None, "section": None},
        ]
        answer.parts = [{"type": "text", "text": "Both say so [S7, S3]. One does [S3]."}]
        await db.commit()
    token = token_of((await client.put(f"/threads/{thread_id}/share")).json())
    reply = (await anonymous.get(f"/shares/{token}")).json()["messages"][1]
    assert reply["text"] == "Both say so [S1, S2]. One does [S2]."
    assert [s["section"] for s in reply["sources"]] == ["4.2 Fees", None]


async def test_a_copy_shows_no_wrong_line_and_keeps_the_warning(client, anonymous):
    """Older answers were saved with the first line of a passage when no line fitted."""
    await client.upload_sample(LEASE)
    answer = await client.ask(FEE)
    async with SessionLocal() as db:
        message = await db.get(Message, uuid.UUID(answer.final["messageId"]))
        wrong = message.citations[0] | {"quotes": ["Zebras graze quietly."], "weak": True}
        message.citations = [wrong]
        await db.commit()
    made = (await client.put(f"/threads/{answer.thread_id}/share")).json()
    reply = (await anonymous.get(f"/shares/{token_of(made)}")).json()["messages"][1]
    assert reply["sources"][0]["quotes"] == [] and reply["sources"][0]["weak"] is True


async def test_two_clicks_at_once_make_one_link(client):
    await client.upload_sample(LEASE)
    thread_id = (await client.ask(FEE)).thread_id
    both = await asyncio.gather(*(client.put(f"/threads/{thread_id}/share") for _ in range(2)))
    assert [r.status_code for r in both] == [200, 200]
    assert both[0].json()["url"] == both[1].json()["url"]


@pytest.mark.parametrize("token", ["x", "x" * 44, "%00" * 43, "'; drop table shares; --", "é" * 43])
async def test_a_strange_token_is_only_a_link_that_does_not_exist(anonymous, token):
    assert (await anonymous.get(f"/shares/{token}")).status_code == 404


async def test_visits_and_changes_are_limited(client, anonymous, monkeypatch):
    thread_id, token = await shared_chat(client)
    monkeypatch.setattr("app.api.shares.VISITS_PER_MINUTE", 2)
    monkeypatch.setattr("app.api.shares.CHANGES_PER_MINUTE", 2)
    seen = [(await anonymous.get(f"/shares/{token}")).status_code for _ in range(3)]
    assert seen == [200, 200, 429]
    assert (await client.put(f"/threads/{thread_id}/share")).status_code == 200
    assert (await client.put(f"/threads/{thread_id}/share")).status_code == 429


async def test_the_token_is_not_logged(client, anonymous, monkeypatch):
    _, token = await shared_chat(client)
    lines = []
    monkeypatch.setattr(app_logging, "event", lambda *args, **fields: lines.append(fields))
    await anonymous.get(f"/shares/{token}")
    assert [line["path"] for line in lines] == ["/api/v1/shares/…"]


async def test_other_ways_into_the_database_see_no_shares(client):
    async with engine.connect() as db:
        query = text("SELECT relrowsecurity FROM pg_class WHERE relname = 'shares'")
        assert await db.scalar(query) is True


async def test_the_download_of_all_data_has_the_link_and_its_copy(client):
    thread_id, token = await shared_chat(client)
    other = await client.thread()
    archive = zipfile.ZipFile(io.BytesIO((await client.get("/account/export")).content))
    chats = {c["id"]: c for c in json.loads(archive.read("data.json"))["chats"]}
    link = chats[thread_id]["shared_link"]
    assert link["url"] == f"{get_settings().web_url}/share/{token}"
    assert link["messages"][0]["text"] == FEE
    assert chats[other]["shared_link"] is None


async def test_deleting_a_file_can_say_which_links_still_quote_it(make_client, anonymous):
    client, stranger = await make_client(), await make_client()
    lease = await client.upload_sample(LEASE)
    handbook = await client.upload_sample("fernhill-api-handbook.md")

    async def links(document_id: str) -> int:
        response = await client.get(f"/documents/{document_id}/links")
        assert response.status_code == 200, response.text
        return response.json()["count"]

    first = (await client.ask(FEE, document_ids=[lease])).thread_id
    assert await links(lease) == 0  # quoted, but not shared
    token = token_of((await client.put(f"/threads/{first}/share")).json())
    assert await links(lease) == 1 and await links(handbook) == 0
    # A copy keeps the old name, and what was written later is not in it.
    await client.patch(f"/documents/{lease}", json={"name": "flat.pdf"})
    await client.ask("How are webhooks signed?", first, document_ids=[handbook])
    assert await links(lease) == 1 and await links(handbook) == 0
    await client.put(f"/threads/{first}/share")
    assert await links(handbook) == 1

    path = f"/documents/{lease}/links"
    assert (await stranger.get(path)).status_code == 404
    assert (await anonymous.get(path)).status_code == 401
    # This is what the window warns about.
    await client.delete(f"/documents/{lease}")
    assert LEASE in (await anonymous.get(f"/shares/{token}")).text
