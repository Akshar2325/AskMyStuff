"""Model fallback, friendly errors, and the offline model's rules."""

import asyncio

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

from app.agent import models
from app.agent.offline import Call, compose_answer, decide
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


def test_the_chain_follows_the_settings(monkeypatch):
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
