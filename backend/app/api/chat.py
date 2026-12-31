"""Streaming chat. The server keeps the history; the browser only sends the new question."""

import asyncio
import datetime as dt
import json
import logging
import time
import uuid
from collections.abc import AsyncIterator
from typing import Literal

from fastapi import APIRouter, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from pydantic_ai import UsageLimits
from pydantic_ai.messages import ModelMessage, ModelRequest, ModelResponse, TextPart, UserPromptPart
from pydantic_ai.run import AgentRunResult
from pydantic_ai.ui.vercel_ai import VercelAIAdapter, VercelAIEventStream
from pydantic_ai.ui.vercel_ai.request_types import SubmitMessage, TextUIPart, UIMessage
from pydantic_ai.ui.vercel_ai.response_types import (
    BaseChunk,
    DataChunk,
    ErrorChunk,
    TextDeltaChunk,
    TextStartChunk,
)
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.agent import calculator
from app.agent.agent import agent
from app.agent.deps import ChatDeps
from app.agent.grounding import (
    REFUSAL,
    check_citations,
    drop_unknown_links,
    is_ungrounded,
    strip_markers,
)
from app.agent.models import ask_utility, chat_model, explain_failure
from app.api.deps import CurrentUser, Db
from app.api.threads import answer_data, chat_scope, own_document_ids, own_thread
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.logging import event
from app.core.ratelimit import check_rate
from app.db.models import MadeFile, Message, Project, Thread, ToolCall, UsageDaily
from app.db.session import SessionLocal
from app.memory import notes
from app.memory import service as memory
from app.rag import follow_ups
from app.rag.embed import get_embedder

router = APIRouter(tags=["chat"])
log = logging.getLogger("askmystuff")

RECENT_MESSAGES = 10  # older ones are in the summary. The website says so: frontend/lib/chat.ts
# Characters of one message. With the limits on tools and passages, no request comes near the
# 200,000 tokens that a model can read at once.
MAX_REMEMBERED = 12_000
SDK_VERSION = 7
TURN_TIMEOUT = 180

_background: set[asyncio.Task] = set()
_active_turns: dict[uuid.UUID, "_Turn"] = {}


class ChatRequest(BaseModel):
    thread_id: uuid.UUID
    trigger: Literal["submit-message", "regenerate-message", "edit-message"] = "submit-message"
    text: str = Field(default="", max_length=4000)
    # For an edit: the question as the user saw it, so that no newer one is replaced by mistake.
    before: str | None = Field(default=None, max_length=4000)
    document_ids: list[uuid.UUID] = []
    model: str | None = Field(default=None, max_length=100)  # one of chat_models() in the account
    length: Literal["short", "normal", "detailed"] = "normal"


class _EventStream(VercelAIEventStream):
    async def on_error(self, error: Exception) -> AsyncIterator[BaseChunk]:
        """Log the real error. Show the user one they can act on."""
        log.error("chat failed", exc_info=error)
        async for chunk in super().on_error(RuntimeError(explain_failure(error))):
            yield chunk


class _Adapter(VercelAIAdapter):
    def build_event_stream(self) -> _EventStream:
        return _EventStream(self.run_input, accept=self.accept, sdk_version=self.sdk_version)


def _later(work) -> asyncio.Task:
    """Run after the reply. The set keeps a reference so the task is not dropped halfway."""
    task = asyncio.create_task(work)
    _background.add(task)
    task.add_done_callback(_background.discard)
    return task


async def background_done() -> None:
    while _background:
        # Taken out here, because waiting for a finished task gives its own clean-up no turn, and
        # this would then go round forever.
        tasks = set(_background)
        await asyncio.gather(*tasks, return_exceptions=True)
        _background.difference_update(tasks)


def is_running(thread_id: uuid.UUID) -> bool:
    return thread_id in _active_turns


async def stop_active_turns() -> None:
    tasks = [turn.task for turn in _active_turns.values() if turn.task]
    for task in tasks:
        if not task.cancelling():
            task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)


async def _check_daily_limit(db: AsyncSession, user_id: uuid.UUID) -> None:
    settings = get_settings()
    used = await db.get(UsageDaily, (user_id, dt.datetime.now(dt.UTC).date()))
    if used and (
        used.requests >= settings.daily_request_limit or used.tokens >= settings.daily_token_limit
    ):
        raise AppError(
            429, "daily_limit", "You have used today's free questions. They reset at midnight UTC."
        )


async def _count_usage(db: AsyncSession, user_id: uuid.UUID, requests: int, tokens: int) -> None:
    today = dt.datetime.now(dt.UTC).date()
    row = insert(UsageDaily).values(user_id=user_id, date=today, requests=requests, tokens=tokens)
    await db.execute(
        row.on_conflict_do_update(
            index_elements=["user_id", "date"],
            set_={
                "requests": UsageDaily.requests + requests,
                "tokens": UsageDaily.tokens + tokens,
            },
        )
    )


async def _question(db: AsyncSession, thread: Thread, body: ChatRequest) -> Message:
    """Store the new question. To answer again, drop the last answer and keep its question, in new
    words after an edit."""
    last = await db.scalar(
        select(Message).where(Message.thread_id == thread.id).order_by(Message.seq.desc()).limit(1)
    )
    if body.trigger != "regenerate-message" and not body.text.strip():
        raise AppError(422, "empty_question", "Type a question first.")
    if body.trigger != "submit-message":
        if last and last.role == "assistant":
            made = [p["data"]["id"] for p in last.parts if p["type"] == "data-file"]
            await db.execute(delete(MadeFile).where(MadeFile.id.in_(made)))
            await notes.take_back(db, last)
            await db.delete(last)
            await db.flush()
            last = await db.scalar(
                select(Message)
                .where(Message.thread_id == thread.id)
                .order_by(Message.seq.desc())
                .limit(1)
            )
        if not last or last.role != "user":
            raise AppError(409, "nothing_to_redo", "There is no question to answer again.")
        if body.trigger == "edit-message":
            if body.before is not None and body.before != message_text(last):
                message = "This chat has changed since you opened it. Load the page again."
                raise AppError(409, "question_changed", message)
            last.parts = [{"type": "text", "text": body.text.strip()}]
        return last
    question = Message(
        thread_id=thread.id,
        seq=(last.seq + 1) if last else 1,
        role="user",
        parts=[{"type": "text", "text": body.text.strip()}],
    )
    db.add(question)
    return question


def message_text(message: Message) -> str:
    return "".join(p["text"] for p in message.parts if p["type"] == "text")


async def _history(db: AsyncSession, thread_id: uuid.UUID, before: int) -> list[ModelMessage]:
    """Recent turns as plain text. Old passages are left out, so they cannot be cited again."""
    rows = await db.scalars(
        select(Message)
        .where(Message.thread_id == thread_id, Message.seq < before)
        .order_by(Message.seq.desc())
        .limit(RECENT_MESSAGES)
    )
    history: list[ModelMessage] = []
    for row in reversed(rows.all()):
        text = message_text(row)[:MAX_REMEMBERED]
        if row.role == "user":
            history.append(ModelRequest(parts=[UserPromptPart(text)]))
        elif text:
            history.append(ModelResponse(parts=[TextPart(strip_markers(text))]))
    return history


@router.post("/chat")
async def chat(body: ChatRequest, request: Request, current: CurrentUser, db: Db):
    settings = get_settings()
    user = current.user
    check_rate(f"chat:{user.id}", settings.chat_per_minute)
    await _check_daily_limit(db, user.id)
    thread = await own_thread(db, current, body.thread_id, lock=True)
    if thread.id in _active_turns:
        raise AppError(409, "chat_running", "Wait for this chat's current answer or stop it first.")
    thread.scope_document_ids = await own_document_ids(
        db, current, body.document_ids, thread.project_id
    )
    if body.document_ids and not thread.scope_document_ids:
        raise AppError(409, "scope_gone", "The files you selected are gone. Pick others.")
    question = await _question(db, thread, body)
    thread.updated_at = func.now()
    await _count_usage(db, user.id, requests=1, tokens=0)
    scope = await chat_scope(db, thread)
    await db.flush()
    text = message_text(question)
    deps = ChatDeps(
        user_id=user.id,
        workspace_id=current.workspace_id,
        embedder=get_embedder(),
        scope=scope,
        memory_enabled=user.memory_enabled,
        length=body.length,
        question=text,
        memory_auto=user.memory_auto,
        message_id=question.id,
        thread_id=thread.id,
    )
    if user.memory_enabled:
        project = await db.get(Project, thread.project_id) if thread.project_id else None
        deps.account = memory.account_basics(
            user, project and project.name, request.cookies.get("NEXT_LOCALE")
        )
    adapter = _Adapter(
        agent=agent,
        run_input=SubmitMessage(
            id=str(thread.id),
            messages=[UIMessage(id=str(question.id), role="user", parts=[TextUIPart(text=text)])],
        ),
        accept=request.headers.get("accept"),
        sdk_version=SDK_VERSION,
    )
    turn = _Turn(thread.id, question.seq + 1, deps, adapter, body.model)
    history = await _history(db, thread.id, question.seq)
    instructions = f"Earlier in this chat: {thread.summary}" if thread.summary else None
    _active_turns[thread.id] = turn
    try:
        await db.commit()
    except BaseException:
        turn.finish()
        raise
    turn.task = asyncio.create_task(turn.run(text, history, instructions))
    turn.task.add_done_callback(lambda _: turn.finish())
    return turn.response()


@router.get("/chat/{thread_id}/stream")
async def resume_chat(thread_id: uuid.UUID, current: CurrentUser, db: Db) -> Response:
    await own_thread(db, current, thread_id)
    turn = _active_turns.get(thread_id)
    await db.rollback()
    return turn.response() if turn else Response(status_code=204)


@router.post("/chat/{thread_id}/stop", status_code=204)
async def stop_chat(thread_id: uuid.UUID, current: CurrentUser, db: Db) -> Response:
    await own_thread(db, current, thread_id, lock=True)
    turn = _active_turns.get(thread_id)
    await db.rollback()
    if turn and turn.task and not turn.task.done() and not turn.task.cancelling():
        turn.task.cancel()
    if turn and turn.task:
        await asyncio.shield(asyncio.gather(turn.task, return_exceptions=True))
    return Response(status_code=204)


@router.post("/chat/{thread_id}/follow-ups")
async def suggest_follow_ups(thread_id: uuid.UUID, current: CurrentUser, db: Db) -> list[str]:
    """What to ask next. Written once for the last answer, then read from it."""
    thread = await own_thread(db, current, thread_id)
    last = await db.scalar(
        select(Message).where(Message.thread_id == thread.id).order_by(Message.seq.desc()).limit(1)
    )
    if not last or last.role != "assistant" or not last.citations:
        return []
    kept = [p["data"] for p in last.parts if p["type"] == follow_ups.PART]
    if kept:
        return kept[0]
    check_rate(f"follow-ups:{current.user.id}", get_settings().chat_per_minute)
    scope = await chat_scope(db, thread)
    asked = await db.scalars(
        select(Message).where(Message.thread_id == thread.id, Message.role == "user")
    )
    questions = await follow_ups.write(
        db, current.workspace_id, scope, last, [message_text(m) for m in asked]
    )
    # The answer may have been replaced or deleted while the questions were written.
    await notes.add_part(db, last.id, {"type": follow_ups.PART, "data": questions})
    await db.commit()
    return questions


class _Turn:
    """One server-owned generation, with a replay buffer for its HTTP subscribers."""

    def __init__(
        self,
        thread_id: uuid.UUID,
        seq: int,
        deps: ChatDeps,
        adapter: _Adapter,
        model: str | None,
    ):
        self.thread_id = thread_id
        self.seq = seq
        self.deps = deps
        self.adapter = adapter
        self.model = model  # what the user chose. The message keeps the one that answered.
        self.question = ""
        self.text = ""
        self.started = time.perf_counter()
        self.saved = False
        self.failure: str | None = None  # why there is no full answer, in words for the user
        self.task: asyncio.Task | None = None
        self.chunks: list[BaseChunk] = []
        self.changed = asyncio.Event()
        self.finished = False

    def finish(self) -> None:
        if _active_turns.get(self.thread_id) is self:
            del _active_turns[self.thread_id]
        self.finished = True
        self.changed.set()

    def publish(self, chunk: BaseChunk) -> None:
        self.chunks.append(chunk)
        self.changed.set()

    async def subscribe(self) -> AsyncIterator[BaseChunk]:
        offset = 0
        while True:
            while offset < len(self.chunks):
                yield self.chunks[offset]
                offset += 1
            if self.finished:
                return
            self.changed.clear()
            await self.changed.wait()

    def response(self) -> StreamingResponse:
        response = self.adapter.streaming_response(self.subscribe())
        response.headers["Cache-Control"] = "no-cache, no-transform"
        response.headers["X-Accel-Buffering"] = "no"
        return response

    async def run(
        self, question: str, history: list[ModelMessage], instructions: str | None
    ) -> None:
        self.question = question
        try:
            async with asyncio.timeout(TURN_TIMEOUT):
                if self.deps.memory_enabled:
                    try:
                        async with SessionLocal() as db:
                            for line in await memory.relevant(
                                db, self.deps.embedder, self.deps.user_id, question
                            ):
                                self.deps.in_prompt.append(self.deps.add_memory(line))
                    except Exception:
                        log.exception("memory lookup failed")
                events = self.adapter.run_stream(
                    model=chat_model(self.model, self.waiting),
                    deps=self.deps,
                    message_history=history,
                    instructions=instructions,
                    usage_limits=UsageLimits(request_limit=12),
                    on_complete=self.complete,
                )
                async for chunk in events:
                    if isinstance(chunk, TextStartChunk) and self.text:
                        self.text += "\n\n"
                    elif isinstance(chunk, TextDeltaChunk):
                        self.text += chunk.delta
                    elif isinstance(chunk, ErrorChunk):
                        self.failure = chunk.error_text
                    self.publish(chunk)
        except TimeoutError:
            self.fail("This answer took too long. Try again.")
        except Exception:
            log.exception("chat generation failed")
            self.fail("Something went wrong while writing this answer.")
        except asyncio.CancelledError:
            if not self.text:
                self.failure = "This answer was stopped before it began."
            raise
        finally:
            # Saved even without a word, so the question does not stand there unanswered later.
            if not self.saved:
                try:
                    await self.save(model=None, tokens_in=None, tokens_out=None)
                except Exception:
                    log.exception("could not save partial answer")

    def waiting(self) -> None:
        """Shown until the next step or word. It is not saved with the answer."""
        self.publish(DataChunk(type="data-waiting", data={}))

    def fail(self, reason: str) -> None:
        self.failure = reason
        self.publish(ErrorChunk(error_text=reason))

    async def complete(self, result: AgentRunResult) -> AsyncIterator[BaseChunk]:
        usage = result.usage
        models = [m.model_name for m in result.new_messages() if isinstance(m, ModelResponse)]
        message = await self.save(models[-1], usage.input_tokens, usage.output_tokens)
        _later(self.follow_up())
        note = notes.write(self.deps, self.question, message)
        notes.follow(message.id, _later(note))
        # The checked text goes along, because it can differ from the words that were streamed.
        data = answer_data(message) | {"text": message_text(message)}
        yield DataChunk(type="data-answer", data=data)

    async def save(
        self, model: str | None, tokens_in: int | None, tokens_out: int | None
    ) -> Message:
        written = "\n".join([self.deps.question, *(p.content for p in self.deps.sources.values())])
        # An answer that broke off keeps its diagrams too. They were checked when they were drawn.
        parts = [drop_unknown_links(self.text, written), *self.deps.diagrams]
        text, citations = check_citations(
            "\n\n".join(part for part in parts if part),
            self.deps.sources,
            used=calculator.sources_used(self.deps.runs),
            worked_out=calculator.results(self.deps.runs),
        )
        known = "\n".join([self.deps.account, *(m.text for m in self.deps.memories.values())])
        if is_ungrounded(text, citations, {run.name for run in self.deps.runs}, known):
            event("ungrounded answer replaced", model=model)
            text = REFUSAL
        failure = self.failure or (None if text else "This answer came back empty. Try again.")
        ending = [{"type": "text", "text": text}] if text else []
        ending += [{"type": "data-file", "data": file} for file in self.deps.files]
        if failure:
            ending.append({"type": "data-failed", "data": {"message": failure}})
        steps = [
            {
                "type": f"tool-{run.name}",
                "toolCallId": f"step-{i}",
                "state": "output-available",
                "input": run.args,
                "output": None,
            }
            for i, run in enumerate(self.deps.runs)
        ]
        details = [
            {
                "type": "data-tool",
                "id": f"step-{i}",
                "data": {
                    "toolCallId": f"step-{i}",
                    "status": run.status,
                    "preview": run.preview,
                    "durationMs": run.duration_ms,
                },
            }
            for i, run in enumerate(self.deps.runs)
        ]
        message = Message(
            id=uuid.uuid4(),
            thread_id=self.thread_id,
            seq=self.seq,
            role="assistant",
            parts=[*steps, *details, *ending, *notes.part_of(self.deps.changes)],
            citations=citations,
            model=model,
            tokens_in=tokens_in,
            tokens_out=tokens_out,
            latency_ms=round((time.perf_counter() - self.started) * 1000),
        )
        async with SessionLocal() as db:
            if await db.get(Thread, self.thread_id):  # it may have been deleted meanwhile
                db.add(message)
                await db.flush()
                db.add_all(
                    ToolCall(
                        message_id=message.id,
                        name=run.name,
                        args=json.loads(json.dumps(run.args, default=str)),
                        result_preview=run.preview,
                        status=run.status,
                        duration_ms=run.duration_ms,
                    )
                    for run in self.deps.runs
                )
                await _count_usage(
                    db, self.deps.user_id, requests=0, tokens=(tokens_in or 0) + (tokens_out or 0)
                )
                await db.commit()
        self.saved = True
        event(
            "chat",
            model=model,
            ms=message.latency_ms,
            tokens_in=tokens_in,
            tokens_out=tokens_out,
            tools=[run.name for run in self.deps.runs],
            citations=len(citations),
        )
        return message

    async def follow_up(self) -> None:
        """Title and rolling summary. None of these may delay or break the reply."""
        try:
            async with SessionLocal() as db:
                question = await db.scalar(
                    select(Message).where(
                        Message.thread_id == self.thread_id, Message.seq == self.seq - 1
                    )
                )
                if question is None:
                    return
                text = message_text(question)
                if self.seq == 2:
                    await _set_title(db, self.thread_id, text)
                await _update_summary(db, self.thread_id, self.seq)
        except Exception:
            log.exception("follow-up failed")


async def _set_title(db: AsyncSession, thread_id: uuid.UUID, question: str) -> None:
    title = await ask_utility(
        "Write a title of 3 to 6 words for a chat that starts with this message. "
        "Sentence case, no quotes, no final period.",
        question,
    )
    thread = await db.get(Thread, thread_id)
    if title and thread:
        thread.title = title.strip()[:80]
        await db.commit()


async def _update_summary(db: AsyncSession, thread_id: uuid.UUID, last_seq: int) -> None:
    """Once turns fall out of the recent window, keep what they were about."""
    if last_seq <= RECENT_MESSAGES:
        return
    older = (
        await db.scalars(
            select(Message)
            .where(Message.thread_id == thread_id, Message.seq <= last_seq - RECENT_MESSAGES)
            .order_by(Message.seq)
        )
    ).all()
    lines = [f"{m.role}: {strip_markers(message_text(m))[:500]}" for m in older]
    summary = await ask_utility(
        "Summarize this earlier part of a chat in at most 5 sentences: what the user asked and "
        "what was settled.",
        "\n".join(lines)[-20_000:],
    )
    if not summary:
        asked = [message_text(m)[:80] for m in older if m.role == "user"]
        summary = "the user asked: " + "; ".join(asked[-8:])
    thread = await db.get(Thread, thread_id)
    if thread:
        thread.summary = summary
        await db.commit()
