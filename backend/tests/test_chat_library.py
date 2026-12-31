"""Finding, renaming, pinning and exporting chats."""

LEASE = "rental-agreement.pdf"


async def test_chats_are_found_by_title_question_and_answer(client):
    await client.upload_sample(LEASE)
    answer = await client.ask("How much is the late fee?")
    other = (await client.post("/threads", json={"title": "100% garden_plans"})).json()["id"]

    async def find(words: str) -> list[dict]:
        return (await client.get("/threads/search", params={"q": words})).json()

    [by_question] = await find("LATE fee")
    assert by_question["id"] == answer.thread_id and "late fee" in by_question["snippet"]
    [by_answer] = await find("more than five days late")
    assert by_answer["id"] == answer.thread_id and "[S" not in by_answer["snippet"]
    [by_title] = await find("garden_plans")
    assert by_title["id"] == other and by_title["snippet"] is None
    # Signs that mean something to the database are only signs here.
    assert [t["id"] for t in await find("0%")] == [other]
    assert await find("gardenXplans") == [] and await find("  ") == []
    # Tool names and file ids are stored with an answer, but nobody typed them.
    assert await find("tool-search") == []


async def test_a_chat_can_be_renamed_and_pinned(client):
    first, second = await client.thread(), await client.thread()
    changed = await client.patch(f"/threads/{first}", json={"title": "  Rent   questions "})
    assert changed.json()["title"] == "Rent questions" and changed.json()["pinned"] is False
    assert [t["id"] for t in (await client.get("/threads")).json()] == [second, first]
    assert (await client.patch(f"/threads/{first}", json={"pinned": True})).json()["pinned"] is True
    assert [t["id"] for t in (await client.get("/threads")).json()] == [first, second]
    assert (await client.patch(f"/threads/{first}", json={"title": "   "})).status_code == 422


async def test_an_export_has_the_answer_and_its_sources(client):
    await client.upload_sample(LEASE)
    answer = await client.ask("How much is the late fee?")
    await client.patch(f"/threads/{answer.thread_id}", json={"title": "किराया: late/fee?"})
    file = await client.get(f"/threads/{answer.thread_id}/export")
    assert file.headers["content-type"].startswith("text/markdown")
    assert file.headers["content-disposition"].endswith("late%20fee.md")
    assert file.text.startswith("# किराया: late/fee?\n\n> How much is the late fee?")
    assert "[^2-1]" in file.text and "\n[^2-1]: rental-agreement.pdf, page 1" in file.text
    assert "[S1]" not in file.text
