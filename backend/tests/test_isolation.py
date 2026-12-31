"""User A must never reach user B's files, passages, chats or memory."""

from sqlalchemy import text

from app.agent.grounding import REFUSAL
from app.db.session import engine
from tests.conftest import SAMPLES


async def test_one_user_cannot_reach_another(make_client):
    alice, bob = await make_client(), await make_client()
    document_id = await alice.upload_sample("rental-agreement.pdf")
    answer = await alice.ask("How much is the late fee?")
    chunk_id = answer.citations[0]["chunk_id"]
    memory_id = (await alice.post("/memories", json={"content": "I rent a flat"})).json()["id"]

    document, thread = f"/documents/{document_id}", f"/threads/{answer.thread_id}"
    attempts = [
        bob.get(document),
        bob.patch(document, json={"name": "mine"}),
        bob.delete(document),
        bob.post(f"{document}/retry"),
        bob.post(f"{document}/complete"),
        bob.put(f"{document}/content", content=b"x"),
        bob.get(f"{document}/passages/{chunk_id}"),
        bob.get(thread),
        bob.delete(thread),
        bob.patch(thread, json={"title": "mine"}),
        bob.get(f"{thread}/export"),
        bob.get(f"{document}/file"),
        bob.post(f"/chat/{answer.thread_id}/follow-ups"),
        bob.post("/chat", json={"thread_id": answer.thread_id, "text": "hi"}),
        bob.patch(f"/memories/{memory_id}", json={"content": "x"}),
        bob.delete(f"/memories/{memory_id}"),
        bob.post("/feedback", json={"message_id": answer.final["messageId"], "rating": "up"}),
    ]
    for attempt in attempts:
        response = await attempt
        assert response.status_code == 404, response.request.url

    for path in ("/documents", "/threads", "/memories", "/threads/search?q=late"):
        assert (await bob.get(path)).json() == []
    assert (await bob.ask("How much is the late fee?")).text.startswith(REFUSAL)
    # Asking with someone else's file id finds nothing either.
    thread_id = await bob.thread()
    body = {"thread_id": thread_id, "text": "late fee?", "document_ids": [document_id]}
    assert (await bob.post("/chat", json=body)).status_code == 409
    # The same file is not a "duplicate" of a file the user cannot see.
    sample = (SAMPLES / "rental-agreement.pdf").read_bytes()
    assert (await bob.upload("rental-agreement.pdf", sample)).status_code == 202
    assert (await alice.get(document)).json()["name"] == "rental-agreement.pdf"


async def test_other_database_roles_see_no_rows(client):
    """What Supabase's public API roles would see: row level security with no policy."""
    await client.upload_sample("rental-agreement.pdf")
    await client.upload("notes.md", b"```mermaid\nflowchart LR\n  A --> B\n```")
    await client.upload("rents.csv", b"Name,Rent\nAnn,12\nTom,15\n")
    async with engine.connect() as db:
        await db.execute(text("CREATE ROLE outsider"))
        await db.execute(text("GRANT SELECT ON ALL TABLES IN SCHEMA public TO outsider"))
        assert await db.scalar(text("SELECT count(*) FROM figures")) == 1
        await db.execute(text("SET LOCAL ROLE outsider"))
        tables = "users documents chunks messages memories auth_sessions figures table_parts"
        for table in tables.split():
            assert await db.scalar(text(f"SELECT count(*) FROM {table}")) == 0, table
        await db.rollback()  # also removes the role
