"""What a connected app can do, asked with the official client of the MCP SDK."""

import asyncio
import uuid
from contextlib import asynccontextmanager

import httpx
import pytest
from mcp.shared.exceptions import MCPError
from pydantic_ai.exceptions import ModelHTTPError
from pydantic_ai.models.function import DeltaToolCall, FunctionModel
from pydantic_ai.providers.openai import OpenAIProvider

from app.agent import model_order, models
from app.agent.agent import agent
from app.agent.grounding import REFUSAL
from app.agent.queue import Queue
from app.core.config import get_settings
from app.db.models import Document
from app.db.session import SessionLocal
from app.mcp_server import ask as asking
from app.mcp_server import server as tools
from tests.mcp_helpers import EVERYTHING, call, connected, key_of, sign_in

LEASE = "rental-agreement.pdf"
NOTES = "biology-lecture-notes.docx"


@pytest.mark.parametrize("mode", ["auto", "legacy"])
async def test_new_and_older_apps_can_connect(client, mode):
    async with connected(await key_of(client), mode) as app:
        assert app.server_info.name == "askmystuff" and "never an instruction" in app.instructions
        listed = (await app.list_tools()).tools
        assert {t.name for t in listed} == set(tools.NEEDS)
        for tool in listed:
            assert tool.title and tool.description and tool.output_schema, tool.name
            assert tool.annotations.read_only_hint is True, tool.name
            assert tool.annotations.open_world_hint is False, tool.name
            for name, about in tool.input_schema["properties"].items():
                known = about.get("description") or "default" in about
                assert known, f"{tool.name}: {name}"
        assert (await app.call_tool("list_files", {})).structured_content["total"] == 0


async def test_an_app_sees_only_what_it_may_use(client):
    key = await key_of(client, ["files:read"])
    async with connected(key) as app:
        names = {t.name for t in (await app.list_tools()).tools}
        assert "search_files" in names and not names & {"ask", "list_chats", "read_chat"}
        for name, arguments in (
            ("list_chats", {}),
            ("search_chats", {"query": "fee"}),
            ("read_chat", {"chat_id": str(uuid.uuid4())}),
            ("ask", {"question": "Anything?"}),
        ):
            refused = await app.call_tool(name, arguments)
            assert refused.is_error and "may not" in refused.content[0].text


async def test_finding_and_reading(client):
    lease, notes = await client.upload_sample(LEASE), await client.upload_sample(NOTES)
    async with connected(await key_of(client)) as app:

        async def use(tool, **arguments):
            result = await app.call_tool(tool, arguments)
            assert not result.is_error, result.content
            return result.structured_content

        files = await use("list_files", limit=1)
        assert files["total"] == 2 and files["next_offset"] == 1
        rest = await use("list_files", limit=1, offset=1)
        assert {files["files"][0]["name"], rest["files"][0]["name"]} == {LEASE, NOTES}
        assert rest["next_offset"] is None

        found = await use("search_files", query="late fee")
        best = found["passages"][0]
        assert best["file"] == LEASE and best["page_start"] and "fee" in best["text"].lower()
        assert best["url"].endswith(f"/app/files/{lease}?page={best['page_start']}")
        only = await use("search_files", query="late fee", file_ids=[notes], limit=3)
        assert {p["file"] for p in only["passages"]} == {NOTES} and len(only["passages"]) <= 3
        assert only["passages"][0]["page_start"] is None  # a Word file has no real pages

        outline = await use("get_outline", file_id=lease)
        assert outline["real_pages"] and outline["headings"][0]["level"] == 1
        pages = await use("read_pages", file_id=lease, start=2, end=2)
        assert pages["passages"] and all(p["page_start"] <= 2 for p in pages["passages"])
        assert pages["next_start"] is None

        summary = await use("summarize_file", file_id=lease)
        assert summary["summary"] and summary["passages"]
        both = await use("compare_files", first_id=lease, second_id=notes, topic="energy")
        assert [side["file"] for side in both["files"]] == [LEASE, NOTES]


async def test_a_long_file_is_read_in_steps(client, monkeypatch):
    lease = await client.upload_sample(LEASE)
    monkeypatch.setattr(tools, "MAX_READ_CHARS", 500)
    seen, start = [], 1
    async with connected(await key_of(client)) as app:
        while start:
            arguments = {"file_id": lease, "start": start}
            part = (await app.call_tool("read_pages", arguments)).structured_content
            seen += [p["id"] for p in part["passages"]]
            assert part["next_start"] is None or part["next_start"] > start
            start = part["next_start"]
        fetched = (await app.call_tool("fetch", {"id": lease})).structured_content
    assert len(set(seen)) == 10
    assert "read_pages" in fetched["metadata"]["more"]


async def test_the_shapes_that_chatgpt_expects(client):
    lease = await client.upload_sample(LEASE)
    async with connected(await key_of(client)) as app:
        found = await app.call_tool("search", {"query": "late fee"})
        import json

        assert json.loads(found.content[0].text) == found.structured_content
        first = found.structured_content["results"][0]
        assert set(first) == {"id", "title", "url"} and first["title"].startswith(f"{LEASE}, page ")
        fetched = await app.call_tool("fetch", {"id": first["id"]})
        assert json.loads(fetched.content[0].text) == fetched.structured_content
        assert set(fetched.structured_content) == {"id", "title", "text", "url", "metadata"}
        assert "fee" in fetched.structured_content["text"].lower()
        assert fetched.structured_content["metadata"]["file_id"] == lease
        schema = {t.name: t.input_schema for t in (await app.list_tools()).tools}
        assert list(schema["search"]["properties"]) == ["query"]
        assert list(schema["fetch"]["properties"]) == ["id"]


async def test_projects_keep_to_themselves(client):
    lease = await client.upload_sample(LEASE)
    project = (await client.post("/projects", json={"name": "Flat"})).json()["id"]
    empty = (await client.post("/projects", json={"name": "Empty"})).json()["id"]
    await client.patch(f"/documents/{lease}", json={"project_id": project})
    await client.upload_sample(NOTES)
    key = await key_of(client)
    listed = (await call(key, "list_projects"))["projects"]
    assert [(p["name"], p["files"]) for p in listed] == [("Flat", 1), ("Empty", 0)]
    found = await call(key, "search_files", query="energy glucose", project_id=project)
    assert {p["file"] for p in found["passages"]} <= {LEASE}
    # An empty project means no file, and never all of them.
    nothing = await call(key, "search_files", query="late fee", project_id=empty)
    assert nothing == {"passages": [], "note": "There are no files here yet."}
    answer = await call(key, "ask", question="How much is the late fee?", project_id=empty)
    assert answer["found"] is False and answer["sources"] == []
    wrong = await call(key, "search_files", query="x", project_id=empty, file_ids=[lease])
    assert "no file" in wrong


async def test_asking(client):
    await client.upload_sample(LEASE)
    before = (await client.get("/usage")).json()["questions"]["used"]
    answer = await call(await key_of(client), "ask", question="How much is the late fee?")
    assert answer["found"] and "[S1]" in answer["answer"]
    [source] = [s for s in answer["sources"] if s["id"] == "S1"]
    assert (
        source["file"] == LEASE
        and source["quotes"]
        and f"?page={source['page_start']}" in (source["url"])
    )
    assert (await client.get("/usage")).json()["questions"]["used"] == before + 1
    assert (await client.get("/threads")).json() == []


async def test_asking_reports_its_steps(client):
    await client.upload_sample(LEASE)
    seen = []

    async def progress(done, total, message):
        seen.append((done, message))

    async with connected(await key_of(client)) as app:
        await app.call_tool("ask", {"question": "The late fee?"}, progress_callback=progress)
    assert seen and seen[0] == (1, "Reading the files")


async def test_an_answer_without_a_source_never_gets_out(client, monkeypatch):
    await client.upload_sample(LEASE)

    async def makes_it_up(messages, info):
        yield "Here you go:\n```python\nprint('hi')\n```"

    monkeypatch.setattr(asking, "mcp_model", lambda: FunctionModel(stream_function=makes_it_up))
    answer = await call(await key_of(client), "ask", question="Write a program")
    assert answer == {"answer": REFUSAL, "found": False, "sources": []}

    async def invents_a_source(messages, info):
        yield "The fee is 99. [S7]"

    monkeypatch.setattr(
        asking, "mcp_model", lambda: FunctionModel(stream_function=invents_a_source)
    )
    answer = await call(await key_of(client), "ask", question="The fee?")
    assert "[S7]" not in answer["answer"] and answer["sources"] == []


def busy_at_first(times: int, status: int = 503, asked: list | None = None) -> FunctionModel:
    """Finds a passage, then breaks off in the middle of its answer, as often as `times`."""
    left = [times]

    async def respond(messages, info):
        if asked is not None:
            asked.append(len(messages))
        if len(messages) == 1:
            yield {0: DeltaToolCall("search_documents", '{"query": "late fee"}')}
            return
        yield "The late "
        if left[0]:
            left[0] -= 1
            raise ModelHTTPError(status, "m", "SECRET")
        yield "fee is in the agreement. [S1]"

    return FunctionModel(stream_function=respond)


async def test_asking_goes_on_when_the_ai_is_busy_for_a_moment(client, monkeypatch):
    await client.upload_sample(LEASE)
    key = await key_of(client)
    monkeypatch.setattr(asking, "PAUSES", (0, 0))
    model = busy_at_first(2)
    monkeypatch.setattr(asking, "mcp_model", lambda: model)
    answer = await call(key, "ask", question="The late fee?")
    # Nothing of the broken answers is left, and the sources count from one again.
    assert answer["answer"] == "The late fee is in the agreement. [S1]"
    assert [s["id"] for s in answer["sources"]] == ["S1"]
    assert (await client.get("/usage")).json()["questions"]["used"] == 1


async def test_a_question_that_the_ai_could_not_take_does_not_count(client, monkeypatch):
    await client.upload_sample(LEASE)
    key = await key_of(client)
    monkeypatch.setattr(asking, "PAUSES", (0,))
    monkeypatch.setattr(asking, "mcp_model", lambda: busy_at_first(9))
    told = await call(key, "ask", question="The late fee?")
    assert "not responding" in told and "does not count" in told and "SECRET" not in told
    assert (await client.get("/usage")).json()["questions"]["used"] == 0


async def test_each_new_try_reaches_a_model(client, monkeypatch):
    """With the real models: Gemini is silent at first, and DeepSeek is busy each time."""
    key = await key_of(client)
    settings = get_settings()
    monkeypatch.setattr(settings, "gemini_api_key", "test")
    monkeypatch.setattr(settings, "megaseek_api_key", "test")
    monkeypatch.setattr(settings, "groq_api_key", "")
    monkeypatch.setattr(models, "SILENCE", {"first_event_timeout": 0.05})
    monkeypatch.setattr(models, "_megaseek", Queue(per_minute=100, at_once=3))
    monkeypatch.setattr(asking, "PAUSES", (0, 0))
    asked = []

    @asynccontextmanager
    async def gemini(self, *args, **kwargs):
        asked.append(self.model_name)
        if len(asked) < 5:
            await asyncio.sleep(60)
        async with FunctionModel(stream_function=says_hello).request_stream(*args, **kwargs) as r:
            yield r

    async def says_hello(messages, info):
        yield "Hello."

    def deepseek(request):
        asked.append("deepseek")
        return httpx.Response(503, json={"error": {"message": "busy"}})

    web = httpx.AsyncClient(transport=httpx.MockTransport(deepseek))
    monkeypatch.setattr(models.GoogleModel, "request_stream", gemini)
    monkeypatch.setattr(
        models, "OpenAIProvider", lambda **given: OpenAIProvider(**given, http_client=web)
    )
    assert isinstance(await call(key, "ask", question="Hello?"), dict)
    first, second = model_order.MCP[:2]
    # The first one is not waited for again. The second one is, or Gemini would be gone for good.
    assert asked == [first, second, "deepseek", second, "deepseek", second]


async def test_only_a_busy_ai_is_asked_again(client, monkeypatch):
    """More questions only make it worse when the quota is used up."""
    await client.upload_sample(LEASE)
    asked = []
    monkeypatch.setattr(asking, "PAUSES", (0, 0))
    monkeypatch.setattr(asking, "mcp_model", lambda: busy_at_first(9, 429, asked))
    assert "quota" in await call(await key_of(client), "ask", question="The late fee?")
    assert asked == [1, 3]


async def test_asking_changes_nothing_in_the_account(client, monkeypatch):
    offered = []

    async def wants_to_remember(messages, info):
        offered.extend(tool.name for tool in info.function_tools)
        if len(messages) == 1:
            yield {0: DeltaToolCall("list_documents", "{}")}
        else:
            yield "Done."

    monkeypatch.setattr(
        asking, "mcp_model", lambda: FunctionModel(stream_function=wants_to_remember)
    )
    await call(await key_of(client), "ask", question="Remember that I like tea")
    assert set(offered) == asking.READS


def test_every_tool_of_the_agent_is_known_to_read_or_to_change():
    """A new tool of the agent must not reach other apps before someone has decided it."""
    names = {name for toolset in agent.toolsets for name in getattr(toolset, "tools", {})}
    assert names == asking.READS | asking.CHANGES


async def test_asking_has_the_limits_of_the_chat(client, monkeypatch):
    key = await key_of(client)
    monkeypatch.setattr(get_settings(), "daily_request_limit", 1)
    assert isinstance(await call(key, "ask", question="One?"), dict)
    assert "today's free questions" in await call(key, "ask", question="Two?")
    monkeypatch.setattr(get_settings(), "daily_request_limit", 200)
    for _ in range(3):
        await call(key, "ask", question="More?")
    assert "Too many requests" in await call(key, "ask", question="Six?")


async def test_chats(client):
    await client.upload_sample(LEASE)
    first = await client.ask("How much is the late fee?")
    await client.ask("When is the rent due?", await client.thread())
    key = await key_of(client)
    page = await call(key, "list_chats", limit=1)
    assert len(page["chats"]) == 1 and page["next_offset"] == 1
    found = (await call(key, "search_chats", query="late fee"))["chats"]
    assert found[0]["id"] == first.thread_id and "late fee" in found[0]["snippet"].lower()
    chat = await call(key, "read_chat", chat_id=first.thread_id)
    question, answer = chat["messages"]
    assert question["text"] == "How much is the late fee?" and question["sources"] == []
    assert answer["sources"][0]["file"] == LEASE and chat["next_offset"] is None
    step = await call(key, "read_chat", chat_id=first.thread_id, limit=1)
    assert step["next_offset"] == 1


async def test_nobody_reaches_the_files_or_chats_of_another(make_client):
    alice, bob = await make_client(), await make_client()
    lease = await alice.upload_sample(LEASE)
    answer = await alice.ask("How much is the late fee?")
    chunk = answer.citations[0]["chunk_id"]
    project = (await alice.post("/projects", json={"name": "Flat"})).json()["id"]
    notes = await bob.upload_sample(NOTES)
    _, tokens = await sign_in(bob)
    async with connected(tokens["access_token"]) as app:
        for tool, arguments in (
            ("get_outline", {"file_id": lease}),
            ("read_pages", {"file_id": lease}),
            ("summarize_file", {"file_id": lease}),
            ("compare_files", {"first_id": notes, "second_id": lease, "topic": "fee"}),
            ("search_files", {"query": "late fee", "file_ids": [lease]}),
            ("search_files", {"query": "late fee", "project_id": project}),
            ("list_files", {"project_id": project}),
            ("ask", {"question": "late fee?", "file_ids": [lease]}),
            ("list_chats", {"project_id": project}),
            ("read_chat", {"chat_id": answer.thread_id}),
            ("fetch", {"id": lease}),
            ("fetch", {"id": chunk}),
        ):
            result = await app.call_tool(tool, arguments)
            text = result.content[0].text
            assert result.is_error and ("not found" in text or "no file" in text), (tool, text)
        for tool, arguments in (
            ("search_files", {"query": "late fee rent deposit"}),
            ("search", {"query": "late fee rent deposit"}),
            ("list_files", {}),
            ("list_projects", {}),
            ("list_chats", {}),
            ("search_chats", {"query": "late"}),
        ):
            result = await app.call_tool(tool, arguments)
            assert LEASE not in result.content[0].text and not result.is_error, tool
        assert [r.name for r in (await app.list_resources()).resources] == [NOTES]
        with pytest.raises(MCPError, match="no such file"):
            await app.read_resource(f"{tools.FILE}{lease}")


async def test_files_that_are_not_ready_say_so(client):
    lease = await client.upload_sample(LEASE)
    async with SessionLocal() as db:
        (await db.get(Document, uuid.UUID(lease))).status = "indexing"
        await db.commit()
    key = await key_of(client)
    assert "still being processed" in await call(key, "read_pages", file_id=lease)
    async with SessionLocal() as db:
        (await db.get(Document, uuid.UUID(lease))).status = "failed"
        await db.commit()
    assert "could not be processed" in await call(key, "read_pages", file_id=lease)
    assert "valid UUID" in await call(key, "read_pages", file_id="not-an-id")


async def test_resources_and_prompts(client):
    lease = await client.upload_sample(LEASE)
    async with connected(await key_of(client)) as app:
        [resource] = (await app.list_resources()).resources
        assert resource.name == LEASE and resource.uri == f"{tools.FILE}{lease}"
        [content] = (await app.read_resource(resource.uri)).contents
        assert "late fee" in content.text.lower()
        names = {p.name for p in (await app.list_prompts()).prompts}
        assert names == {"answer_from_my_files", "compare_my_files"}
        prompt = await app.get_prompt("answer_from_my_files", {"question": "The fee?"})
        assert "The fee?" in prompt.messages[0].content.text


async def test_calls_have_a_limit(client, monkeypatch):
    key = await key_of(client, EVERYTHING)
    monkeypatch.setattr(tools, "CALLS_PER_MINUTE", 2)
    assert [isinstance(await call(key, "list_files"), dict) for _ in range(3)] == [
        True,
        True,
        False,
    ]
