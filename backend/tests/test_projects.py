"""Chats in a project use the files of that project and no others."""

from app.agent.grounding import REFUSAL
from tests.conftest import SAMPLES

LEASE, HANDBOOK = "rental-agreement.pdf", "fernhill-api-handbook.md"
FEE, LIMIT = "How much is the late fee?", "How many requests per minute does the API allow?"


async def project(client, name="Flat") -> str:
    response = await client.post("/projects", json={"name": name})
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def project_thread(client, project_id: str, **body) -> str:
    response = await client.post("/threads", json={"title": "Q", "project_id": project_id, **body})
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def test_a_project_chat_only_sees_its_own_files(client):
    lease, handbook = await client.upload_sample(LEASE), await client.upload_sample(HANDBOOK)
    flat = await project(client)
    await client.patch(f"/documents/{lease}", json={"project_id": flat})
    thread = await project_thread(client, flat)

    assert "35" in (await client.ask(FEE, thread)).text
    assert (await client.ask(LIMIT, thread)).text == REFUSAL
    listed = await client.ask("What files do you have?", thread)
    assert LEASE in listed.text and HANDBOOK not in listed.text
    # Naming a file from outside the project does not open it.
    body = {"thread_id": thread, "text": LIMIT, "document_ids": [handbook]}
    assert (await client.post("/chat", json=body)).status_code == 409
    # A chat outside every project still searches all files.
    assert "600" in (await client.ask(LIMIT)).text


async def test_an_empty_project_searches_nothing(client):
    await client.upload_sample(LEASE)
    thread = await project_thread(client, await project(client))
    answer = await client.ask(FEE, thread)
    assert answer.text.startswith(REFUSAL) and "no files yet" in answer.text
    assert answer.citations == []


async def test_upload_into_a_project_and_move_out(client):
    flat = await project(client)
    data = (SAMPLES / LEASE).read_bytes()
    created = await client.post(
        "/documents/upload-url", json={"name": LEASE, "size": len(data), "project_id": flat}
    )
    document = created.json()["document"]
    assert document["project_id"] == flat
    await client.put_content(created, data)
    await client.post(f"/documents/{document['id']}/complete")
    assert (await client.get("/projects")).json()[0]["files"] == 1
    # A rename leaves the project alone. Null takes the file out.
    renamed = await client.patch(f"/documents/{document['id']}", json={"name": "lease"})
    assert renamed.json()["project_id"] == flat
    moved = await client.patch(f"/documents/{document['id']}", json={"project_id": None})
    assert moved.json()["project_id"] is None and moved.json()["name"] == "lease.pdf"


async def test_deleting_a_project_removes_chats_and_keeps_files(client):
    lease = await client.upload_sample(LEASE)
    flat = await project(client)
    await client.patch(f"/documents/{lease}", json={"project_id": flat})
    thread = await project_thread(client, flat)
    renamed = await client.patch(f"/projects/{flat}", json={"name": "  New   name "})
    assert renamed.json()["name"] == "New name"
    assert (await client.delete(f"/projects/{flat}")).status_code == 204
    assert (await client.get(f"/threads/{thread}")).status_code == 404
    assert (await client.get(f"/documents/{lease}")).json()["project_id"] is None
    assert (await client.post("/projects", json={"name": "   "})).status_code == 422


async def test_projects_of_other_users_are_out_of_reach(make_client):
    alice, bob = await make_client(), await make_client()
    flat = await project(alice)
    theirs = await bob.upload_sample(LEASE)
    attempts = [
        bob.patch(f"/projects/{flat}", json={"name": "x"}),
        bob.delete(f"/projects/{flat}"),
        bob.post("/threads", json={"title": "x", "project_id": flat}),
        bob.patch(f"/documents/{theirs}", json={"project_id": flat}),
        bob.post("/documents/upload-url", json={"name": "a.md", "size": 1, "project_id": flat}),
    ]
    for attempt in attempts:
        assert (await attempt).status_code == 404
    assert (await bob.get("/projects")).json() == []
