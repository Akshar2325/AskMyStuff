"""Model fallback, friendly errors, and the offline model's rules."""

import asyncio
import json
import time
from contextlib import asynccontextmanager

import httpx
import pytest
from pydantic_ai import Agent
from pydantic_ai.exceptions import (
    FallbackExceptionGroup,
    ModelConnectionError,
    ModelHTTPError,
    ModelRequestTimeout,
)
from pydantic_ai.messages import ModelResponse, TextPart
from pydantic_ai.models.fallback import FallbackModel
from pydantic_ai.models.function import FunctionModel
from pydantic_ai.providers.openai import OpenAIProvider

from app.agent import model_order, models, queue
from app.agent.model_order import CHAT
from app.agent.offline import Call, compose_answer, decide
from app.agent.queue import Queue
from app.api import chat
from app.core.config import get_settings
from app.rag.embed import LocalEmbedder


def failing(status: int) -> FunctionModel:
    def respond(messages, info):
        raise ModelHTTPError(status, "primary")

    return FunctionModel(respond)


def working() -> FunctionModel:
    return FunctionModel(lambda messages, info: ModelResponse(parts=[TextPart("from fallback")]))


@pytest.mark.parametrize("status", [413, 429, 500, 503])
async def test_quota_and_server_errors_use_the_fallback(status):
    model = FallbackModel(failing(status), working(), fallback_on=models.is_temporary)
    assert (await Agent(model).run("hi")).output == "from fallback"


async def test_a_bad_request_does_not_use_the_fallback():
    model = FallbackModel(failing(400), working(), fallback_on=models.is_temporary)
    with pytest.raises(ModelHTTPError):
        await Agent(model).run("hi")


async def test_a_model_that_says_nothing_uses_the_fallback():
    async def silent(messages, info):
        await asyncio.sleep(60)
        yield "too late"

    async def answers(messages, info):
        yield "from fallback"

    model = FallbackModel(
        FunctionModel(stream_function=silent, settings={"first_event_timeout": 0.05}),
        FunctionModel(stream_function=answers),
        fallback_on=models.is_temporary,
    )
    async with asyncio.timeout(5), Agent(model).run_stream("hi") as result:
        assert await result.get_output() == "from fallback"


async def test_a_silent_model_is_waited_for_only_once_in_an_answer(monkeypatch):
    monkeypatch.setattr(get_settings(), "gemini_api_key", "test")
    monkeypatch.setattr(get_settings(), "groq_api_key", "")
    monkeypatch.setattr(models, "SILENCE", {"first_event_timeout": 0.05})
    asked = []

    @asynccontextmanager
    async def request_stream(self, *args, **kwargs):
        asked.append(self.model_name)
        await asyncio.sleep(60)
        yield

    monkeypatch.setattr(models.GoogleModel, "request_stream", request_stream)
    first, last = (m.model_name for m in models.chat_model().models)
    model = models.chat_model()
    for _ in range(2):
        with pytest.raises(FallbackExceptionGroup):
            async with asyncio.timeout(5), Agent(model).run_stream("hi"):
                pass
    # The last one is always asked: there is nobody after it.
    assert asked == [first, last, last]


def test_every_chat_model_has_a_limited_wait(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "gemini_api_key", "test")
    monkeypatch.setattr(settings, "groq_api_key", "test")
    waits = [m.settings["first_event_timeout"] for m in models.chat_model().models]
    # Even if every model is silent, there is time left to say so.
    assert sum(waits) < chat.TURN_TIMEOUT


async def test_a_small_task_that_hangs_gives_up(monkeypatch):
    async def hang(messages, info):
        await asyncio.sleep(60)

    monkeypatch.setattr(get_settings(), "gemini_api_key", "test")
    monkeypatch.setattr(models, "_one", lambda name: FunctionModel(hang))
    async with asyncio.timeout(5):
        assert await models.ask_utility("Summarize", "text", seconds=0.05) is None


def test_the_chain_follows_the_list_and_the_keys(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "gemini_api_key", "test")
    monkeypatch.setattr(settings, "groq_api_key", "")
    names = [m.model_name for m in models.chat_model().models]
    assert names == ["gemini-3.8-flash", "gemini-3.5-flash-lite"]  # no Groq key, no Groq
    monkeypatch.setattr(settings, "groq_api_key", "test")
    assert models.chat_model().models[-1].model_name == "openai/gpt-oss-120b"


def test_errors_are_explained_without_provider_details():
    quota = FallbackExceptionGroup("all failed", [ModelHTTPError(429, "m", "SECRET BODY")])
    assert "quota" in models.explain_failure(quota)
    assert not models.is_busy(quota)
    mixed = [ModelHTTPError(503, "gemini"), ModelHTTPError(429, "groq")]
    assert models.is_busy(FallbackExceptionGroup("all failed", mixed))
    assert "GEMINI_API_KEY" in models.explain_failure(ModelHTTPError(403, "m"))
    assert "SECRET" not in models.explain_failure(ValueError("SECRET"))
    for silent in (ModelRequestTimeout("m", 30), ModelConnectionError("m", "SECRET")):
        assert "not responding" in models.explain_failure(silent)


# --- offline rules ---


@pytest.mark.parametrize(
    ("question", "tool"),
    [
        ("How long is the notice period?", "search_documents"),
        ("Remember that I like short answers", "save_memory"),
        ("What files do I have?", "list_documents"),
        ("Summarize the rental agreement", "list_documents"),
        ("Which documents mention pets?", "search_documents"),
    ],
)
def test_questions_pick_the_right_tool(question, tool):
    step = decide([question], [], "")
    assert isinstance(step, Call) and step.tool == tool


def test_greetings_use_no_tool():
    assert isinstance(decide(["hello"], [], ""), str)
    assert isinstance(decide(["hello, how long is the notice period for tenants?"], [], ""), Call)


def test_follow_up_questions_search_with_the_last_one():
    step = decide(["How many days for urgent repairs?", "And other repairs?"], [], "")
    assert "urgent" in step.args["query"]


PASSAGES = [
    {
        "id": "S1",
        "file": "lease.pdf",
        "section": "Rent",
        "text": "Rent is due on the first. The late fee is 35.",
    },
    {
        "id": "S2",
        "file": "lease.pdf",
        "section": "Pets",
        "text": "One cat is allowed. Birds are not allowed.",
    },
]


def test_answers_quote_and_cite():
    assert compose_answer("How much is the late fee?", PASSAGES) == "The late fee is 35. [S1]"


def test_weak_matches_are_refused():
    assert compose_answer("Who won the football match in Madrid?", PASSAGES) is None
    assert compose_answer("How much is parking?", PASSAGES) is None
    assert compose_answer("the of and", PASSAGES) is None


async def test_local_embeddings_are_stable_and_rank_shared_words_first():
    embed = LocalEmbedder()
    query = await embed.embed_query("return of the deposit")
    near, far = await embed.embed_documents(
        "x", ["The deposit is returned in 21 days", "Birds sing at dawn"]
    )
    assert len(query) == 768
    assert query == await embed.embed_query("return of the deposit")

    def dot(a, b):
        return sum(x * y for x, y in zip(a, b, strict=True))

    assert dot(query, near) > dot(query, far) + 0.2
    assert sum(v * v for v in await embed.embed_query("???")) == pytest.approx(1)


def test_topic_word_beats_a_rarer_filler_word():
    passages = [
        {"id": "S1", "file": "bio.docx", "section": "Chain", "text": "Protons flow back. It ends."},
        {
            "id": "S2",
            "file": "lease.pdf",
            "section": "4. Deposit",
            "text": "The deposit is protected. The landlord must return the deposit in 21 days.",
        },
    ]
    answer = compose_answer("When will I get my deposit back?", passages)
    assert "21 days" in answer and "Protons" not in answer
    assert "21 days" in compose_answer("When will I get my deposit back?", passages[1:])


@pytest.fixture
def megaseek(monkeypatch):
    """DeepSeek is offered. Its server gives these replies in turn, and then the last one again."""
    settings = get_settings()
    monkeypatch.setattr(settings, "gemini_api_key", "test")
    monkeypatch.setattr(settings, "megaseek_api_key", "secret-key")
    monkeypatch.setattr(models, "PAUSE", 0)
    monkeypatch.setattr(models, "_megaseek", Queue(per_minute=100, at_once=3))

    async def gemini(messages, info):
        yield "from Gemini"

    monkeypatch.setattr(
        models, "_one", lambda name: FunctionModel(stream_function=gemini, model_name=name)
    )
    asked, replies = [], []

    def answer(request: httpx.Request) -> httpx.Response:
        asked.append(request)
        return replies.pop(0) if len(replies) > 1 else replies[0]

    client = httpx.AsyncClient(transport=httpx.MockTransport(answer))
    monkeypatch.setattr(
        models, "OpenAIProvider", lambda **given: OpenAIProvider(**given, http_client=client)
    )
    return asked, replies


def deepseek_says(text: str) -> httpx.Response:
    delta = {"index": 0, "delta": {"role": "assistant", "content": text}, "finish_reason": "stop"}
    chunk = {"id": "1", "object": "chat.completion.chunk", "created": 1, "model": models.DEEPSEEK}
    body = f"data: {json.dumps(chunk | {'choices': [delta]})}\n\ndata: [DONE]\n\n"
    return httpx.Response(200, text=body, headers={"content-type": "text/event-stream"})


def busy(status: int = 429) -> httpx.Response:
    return httpx.Response(status, json={"error": {"message": "Too many requests right now."}})


async def answer_of(model) -> tuple[str, str]:
    async with Agent(model).run_stream("hi") as result:
        return await result.get_output(), result.response.model_name


async def test_deepseek_is_asked_three_times_before_gemini_answers(megaseek):
    asked, replies = megaseek
    replies += [busy(), busy(503), deepseek_says("from DeepSeek")]
    assert await answer_of(models.chat_model(models.DEEPSEEK)) == (
        "from DeepSeek",
        models.DEEPSEEK,
    )
    assert len(asked) == 3
    assert str(asked[0].url) == "https://api.megaseek.dev/v1/chat/completions"
    assert asked[0].headers["authorization"] == "Bearer secret-key"
    assert json.loads(asked[0].content)["stream"] is True

    # A wrong key or an empty account is no reason to leave the reader without an answer either.
    for status in (429, 401, 402):
        asked.clear()
        replies[:] = [busy(status)]
        model = models.chat_model(models.DEEPSEEK)
        assert await answer_of(model) == ("from Gemini", CHAT[0])
        assert len(asked) == 3
        # The next step of the same answer does not wait for it again.
        assert (await answer_of(model))[0] == "from Gemini"
        assert len(asked) == 3


def test_the_name_in_the_chat_follows_the_order(megaseek, monkeypatch):
    monkeypatch.setattr(get_settings(), "groq_api_key", "test")
    monkeypatch.setattr(model_order, "CHAT", ["groq:openai/gpt-oss-120b", *CHAT[:2]])
    assert models.chat_models() == ["openai/gpt-oss-120b", models.DEEPSEEK]
    monkeypatch.setattr(model_order, "CHAT", [models.DEEPSEEK, *CHAT])
    assert models.chat_models() == [models.DEEPSEEK]
    names = [m.model_name for m in models.chat_model().models]
    assert names[:4] == [models.DEEPSEEK] * models.TRIES + CHAT[:1]
    monkeypatch.setattr(get_settings(), "megaseek_api_key", "")
    assert models.chat_models() == CHAT[:1]


async def test_deepseek_helps_connected_apps_when_gemini_is_busy(megaseek, monkeypatch):
    asked, replies = megaseek
    status = 503

    async def overloaded(messages, info):
        raise ModelHTTPError(status, "gemini")
        yield

    def one(name):
        if name.startswith("gemini"):
            return FunctionModel(stream_function=overloaded, model_name=name)
        return gemini(name)

    gemini = models._one
    monkeypatch.setattr(models, "_one", one)
    monkeypatch.setattr(get_settings(), "groq_api_key", "test")
    assert [m.model_name for m in models.mcp_model().models] == model_order.MCP
    replies.append(deepseek_says("from DeepSeek"))
    assert await answer_of(models.mcp_model()) == ("from DeepSeek", models.DEEPSEEK)

    # It gets one try, and the next step of the same answer goes past it.
    asked.clear()
    replies[:] = [busy()]
    model = models.mcp_model()
    for _ in range(2):
        assert (await answer_of(model))[1] == model_order.MCP[-1]
    assert len(asked) == 1

    # In the chat, only someone who chooses DeepSeek gets it.
    assert models.DEEPSEEK not in [m.model_name for m in models.chat_model().models]
    # When nobody answers, the reason is that of the others: its key is not theirs.
    monkeypatch.setattr(model_order, "MCP", model_order.MCP[:-1])
    replies[:] = [busy(401)]
    with pytest.raises(FallbackExceptionGroup) as failed:
        await answer_of(models.mcp_model())
    assert models.is_busy(failed.value)
    assert "not responding" in models.explain_failure(failed.value)
    # It may answer a moment later, although the quota of the others is used up.
    status = 429
    replies[:] = [busy(503)]
    with pytest.raises(FallbackExceptionGroup) as failed:
        await answer_of(models.mcp_model())
    assert models.is_busy(failed.value) and "quota" in models.explain_failure(failed.value)
    monkeypatch.setattr(get_settings(), "megaseek_api_key", "")
    assert models.DEEPSEEK not in [m.model_name for m in models.mcp_model().models]


def test_only_a_model_that_is_offered_can_be_chosen(megaseek, monkeypatch):
    settings = get_settings()
    assert models.chat_models() == [CHAT[0], models.DEEPSEEK]
    for wanted in (None, CHAT[0], "gpt-unknown"):
        assert models.chat_model(wanted).models[0].model_name == CHAT[0]
    # The queue, three tries and then every other model still leave time to say that none answered.
    tries = models.TRIES * (models.SILENCE_DEEPSEEK + models.PAUSE)
    others = 3 * models.SILENCE["first_event_timeout"]
    assert models.PATIENCE + tries + others < chat.TURN_TIMEOUT
    monkeypatch.setattr(settings, "megaseek_api_key", "")
    assert models.chat_models() == [CHAT[0]]
    assert models.chat_model(models.DEEPSEEK).models[0].model_name == CHAT[0]
    monkeypatch.setattr(settings, "gemini_api_key", "")
    assert models.chat_models() == []


async def test_the_queue_keeps_to_both_limits(monkeypatch):
    monkeypatch.setattr(queue, "MINUTE", 0.3)
    line, waited, running, most, starts = Queue(per_minute=4, at_once=2), [], 0, 0, []

    async def request():
        nonlocal running, most
        await line.enter(lambda: waited.append(1))
        starts.append(time.monotonic())
        running += 1
        most = max(most, running)
        await asyncio.sleep(0.02)
        running -= 1
        line.leave()

    async with asyncio.timeout(5):
        await asyncio.gather(*(request() for _ in range(10)))
    assert most == 2 and len(waited) == 8
    # The fifth after any request starts a whole "minute" later.
    assert all(later - first >= 0.29 for first, later in zip(starts, starts[4:], strict=False))


async def test_someone_who_leaves_the_queue_gives_the_place_back(monkeypatch):
    line = Queue(per_minute=1, at_once=1)
    await line.enter(lambda: None)
    line.leave()
    for _ in range(3):  # the minute is full, so each gives up while holding the only place
        with pytest.raises(TimeoutError):
            async with asyncio.timeout(0.01):
                await line.enter(lambda: None)
    monkeypatch.setattr(queue, "MINUTE", 0)
    async with asyncio.timeout(1):
        await line.enter(lambda: None)


async def test_gemini_answers_when_the_queue_is_too_long(megaseek, monkeypatch):
    asked, replies = megaseek
    replies.append(deepseek_says("from DeepSeek"))
    monkeypatch.setattr(models, "_megaseek", Queue(per_minute=1, at_once=3))
    monkeypatch.setattr(models._DeepSeek, "patience", 0.05)
    waited = []
    first, second = (models.chat_model(models.DEEPSEEK, lambda: waited.append(1)) for _ in range(2))
    assert (await answer_of(first))[0] == "from DeepSeek" and not waited
    assert (await answer_of(second))[0] == "from Gemini" and waited
    assert len(asked) == 1  # not one request more than the limit
