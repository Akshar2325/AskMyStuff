"""One question from another app, answered like in the chat and with the same check at the end.

Nothing is saved in the person's chats and nothing in their account changes: the agent keeps only
the tools that read. What is remembered about the person stays out of it.
"""

import asyncio
import logging
import time
import uuid
from collections.abc import AsyncIterable, Awaitable, Callable

from pydantic_ai import UsageLimits
from pydantic_ai.messages import AgentStreamEvent, FunctionToolCallEvent, ModelResponse
from pydantic_ai.toolsets import CombinedToolset

from app.agent.agent import agent
from app.agent.deps import ChatDeps
from app.agent.models import explain_failure, is_busy, mcp_model, next_try
from app.agent.settle import settle
from app.api.chat import check_daily_limit, count_usage
from app.api.deps import Current
from app.core.logging import event
from app.db.session import SessionLocal
from app.rag.embed import get_embedder

log = logging.getLogger("askmystuff")

# A new tool of the agent has to be put into one of these two. tests/test_mcp_tools.py checks it.
READS = {
    "list_documents",
    "search_documents",
    "get_outline",
    "read_pages",
    "summarize_document",
    "compare_documents",
    "calculate",
    "calculate_table",
}
CHANGES = {
    *("read_memory", "save_memory", "update_memory", "forget_memory"),
    *("draw_diagram", "create_files"),
}
TIMEOUT = 100  # seconds. The website's proxy waits two minutes, and many apps no longer than that.
PAUSES = (2, 5, 10, 20)  # seconds before the next try, while every model is busy


class NoAnswer(Exception):
    """With the reason, in words for a person."""


async def _take_back(user_id: uuid.UUID) -> None:
    """The AI was busy, so the question does not count as one of today's."""
    async with SessionLocal() as db:
        await count_usage(db, user_id, requests=-1, tokens=0)
        await db.commit()


async def answer(
    current: Current,
    question: str,
    scope: list[uuid.UUID] | None,
    on_step: Callable[[], Awaitable[None]],
) -> tuple[str, list[dict]]:
    """The checked answer with its citations. `scope` as everywhere: None is every file."""
    user_id = current.user.id
    async with SessionLocal() as db:
        await check_daily_limit(db, user_id)
        await count_usage(db, user_id, requests=1, tokens=0)
        await db.commit()
    model = mcp_model()
    pauses = iter(PAUSES)
    busy = False
    started = time.perf_counter()

    async def follow(_, events: AsyncIterable[AgentStreamEvent]) -> None:
        # Being here at all makes the model stream, as in the chat. Only then does a silent model
        # make way for the next one.
        async for each in events:
            if isinstance(each, FunctionToolCallEvent):
                await on_step()

    reading = CombinedToolset(agent.toolsets).filtered(lambda _, tool: tool.name in READS)
    try:
        async with asyncio.timeout(TIMEOUT):
            while True:
                # From the beginning each time, so nothing of a broken answer is left. The chat
                # cannot do that: people have read the first half already.
                deps = ChatDeps(
                    user_id=user_id,
                    workspace_id=current.workspace_id,
                    embedder=get_embedder(),
                    scope=scope,
                    memory_enabled=False,
                    question=question,
                )
                try:
                    with agent.override(toolsets=[reading], tools=[]):
                        result = await agent.run(
                            question,
                            model=model,
                            deps=deps,
                            usage_limits=UsageLimits(request_limit=12),
                            event_stream_handler=follow,
                        )
                    break
                except Exception as error:
                    busy = is_busy(error)
                    pause = next(pauses, None) if busy else None
                    if pause is None:
                        raise
                    event("mcp ask again", error=type(error).__name__, pause=pause)
                    await asyncio.sleep(pause)
                    next_try(model)
    except TimeoutError:
        if busy:
            await _take_back(user_id)
        message = "This answer took too long. Try again, or ask about one file."
        raise NoAnswer(message) from None
    except Exception as error:
        log.exception("answer for an app failed")
        message = explain_failure(error)
        if busy:
            await _take_back(user_id)
            message += " This question does not count."
        raise NoAnswer(message) from error
    text, citations, replaced = settle(result.output, deps)
    usage = result.usage
    models = [m.model_name for m in result.new_messages() if isinstance(m, ModelResponse)]
    async with SessionLocal() as db:
        tokens = (usage.input_tokens or 0) + (usage.output_tokens or 0)
        await count_usage(db, user_id, requests=0, tokens=tokens)
        await db.commit()
    event(
        "mcp ask",
        model=models[-1] if models else None,
        ms=round((time.perf_counter() - started) * 1000),
        tools=[run.name for run in deps.runs],
        citations=len(citations),
        replaced=replaced,
    )
    return text, citations
