"""Model router: the chosen model first, then the fallbacks, or the offline model without a key."""

import asyncio
import logging
import time
from collections.abc import Callable
from contextlib import asynccontextmanager

from pydantic_ai import Agent
from pydantic_ai.exceptions import (
    FallbackExceptionGroup,
    ModelConnectionError,
    ModelHTTPError,
    ModelRequestTimeout,
)
from pydantic_ai.models import Model
from pydantic_ai.models.fallback import FallbackModel
from pydantic_ai.models.google import GoogleModel
from pydantic_ai.models.groq import GroqModel
from pydantic_ai.models.openai import OpenAIChatModel
from pydantic_ai.profiles import InlineDefsJsonSchemaTransformer, ModelProfile
from pydantic_ai.providers.google import GoogleProvider
from pydantic_ai.providers.groq import GroqProvider
from pydantic_ai.providers.openai import OpenAIProvider
from pydantic_ai.settings import ModelSettings

from app.agent import model_order
from app.agent.model_order import DEEPSEEK
from app.agent.offline import build_offline_model
from app.agent.queue import Queue
from app.core.config import get_settings
from app.core.logging import event

log = logging.getLogger("askmystuff")

# A model that has said nothing for this long is given up for the next one. The provider's own
# limit is 20 minutes, which is longer than a whole turn may take.
SILENCE = ModelSettings(first_event_timeout=30)

# DeepSeek only writes answers. Search, titles and summaries stay with Gemini.
MEGASEEK_URL = "https://api.megaseek.dev/v1"
# It is often too busy, and says so only after 20 to 30 seconds. A good answer starts within 17.
TRIES = 3
PAUSE = 1  # seconds between two tries
SILENCE_DEEPSEEK = 20  # seconds
PATIENCE = 25  # seconds that one answer may stand in the queue, all its steps together
PATIENCE_BACKUP = 5  # the same, when other models were asked before it
_megaseek = Queue(per_minute=10, at_once=3)  # the limits of the key


def is_temporary(exc: Exception) -> bool:
    """Quota, server and connection errors are worth another model. A bad request is not."""
    if _is_silent(exc):
        return True
    # Groq answers 413 when a request alone is over the limit for a minute.
    return isinstance(exc, ModelHTTPError) and (
        exc.status_code in (413, 429) or exc.status_code >= 500
    )


def _is_silent(exc: Exception) -> bool:
    return isinstance(exc, ModelConnectionError | ModelRequestTimeout)


def _causes(exc: Exception) -> list[Exception]:
    return list(exc.exceptions) if isinstance(exc, FallbackExceptionGroup) else [exc]


def _any_busy(causes: list[Exception]) -> bool:
    return any(
        _is_silent(c) or (isinstance(c, ModelHTTPError) and c.status_code >= 500) for c in causes
    )


def is_busy(exc: Exception) -> bool:
    """At least one is overloaded or silent, so the same question may work a moment later. When
    only quotas are used up it will not, and asking again would use more of them."""
    return _any_busy(_causes(exc))


class _Gemini(GoogleModel):
    """Belongs to one answer, which asks the model again at each step."""

    silent = False  # said nothing in this answer. Each step would wait for it again

    @asynccontextmanager
    async def request_stream(self, *args, **kwargs):
        if self.silent:
            raise ModelConnectionError(self.model_name, "was silent before in this answer")
        async with super().request_stream(*args, **kwargs) as response:
            yield response


def _one(name: str) -> Model:
    settings = get_settings()
    if name.startswith("groq:"):
        return GroqModel(
            name.removeprefix("groq:"),
            provider=GroqProvider(api_key=settings.groq_api_key),
            settings=SILENCE,
        )
    return _Gemini(name, provider=GoogleProvider(api_key=settings.gemini_api_key), settings=SILENCE)


class _DeepSeek(OpenAIChatModel):
    """Has three tries for a whole answer, however many steps it takes. Then Gemini goes on."""

    left = TRIES
    patience: float = PATIENCE
    waiting: Callable[[], None]  # tells the reader that it takes longer

    @asynccontextmanager
    async def request_stream(self, *args, **kwargs):
        if not self.left:
            raise ModelConnectionError(self.model_name, "no tries left")
        await self._stand_in_queue()
        try:
            async with super().request_stream(*args, **kwargs) as response:
                yield response
        finally:
            _megaseek.leave()

    async def _stand_in_queue(self) -> None:
        began = time.monotonic()
        try:
            async with asyncio.timeout(self.patience):
                await _megaseek.enter(self.waiting)
        except TimeoutError:
            self.left = 0
            event("model queue too long", model=DEEPSEEK)
            raise ModelConnectionError(self.model_name, "the queue is too long") from None
        finally:
            self.patience = max(0, self.patience - (time.monotonic() - began))

    async def try_again(self, exc: Exception) -> bool:
        """After any failure before the first word. The reader only learns that it takes longer."""
        if self.left:
            self.left -= 1
            status = getattr(exc, "status_code", None)
            event("model failed", model=DEEPSEEK, status=status, error=type(exc).__name__)
            self.waiting()
            await asyncio.sleep(PAUSE if self.left else 0)
        return True


def _has_key(name: str) -> bool:
    settings = get_settings()
    if name == DEEPSEEK:
        return bool(settings.megaseek_api_key)
    return bool(settings.groq_api_key if name.startswith("groq:") else settings.gemini_api_key)


def chat_models() -> list[str]:
    """What people can choose from in a chat. The first one is the default."""
    settings = get_settings()
    if settings.ai_mode == "offline":
        return []
    first = next(name for name in model_order.CHAT if _has_key(name))
    offered = [first.removeprefix("groq:"), *([DEEPSEEK] if _has_key(DEEPSEEK) else [])]
    return list(dict.fromkeys(offered))


def _deepseek(waiting: Callable[[], None], first: bool) -> _DeepSeek:
    model = _DeepSeek(
        DEEPSEEK,
        provider=OpenAIProvider(base_url=MEGASEEK_URL, api_key=get_settings().megaseek_api_key),
        # For each silence. The library's own limit would count the time in the queue too.
        settings=ModelSettings(timeout=SILENCE_DEEPSEEK, max_retries=0),
        # Not every service that speaks this protocol follows a "$ref" in the input of a tool.
        profile=ModelProfile(json_schema_transformer=InlineDefsJsonSchemaTransformer),
    )
    model.waiting = waiting
    if not first:  # the time is short by then, and others may come after it
        model.left = 1
        model.patience = PATIENCE_BACKUP
    return model


def _in_order(names: list[str], waiting: Callable[[], None]) -> Model:
    """One model after the other, for one answer."""
    chain: list[Model] = []
    for name in filter(_has_key, names):
        if name == DEEPSEEK:
            model = _deepseek(waiting, first=not chain)
            chain += [model] * model.left
        else:
            chain.append(_one(name))

    async def next_one(exc: Exception) -> bool:
        name = getattr(exc, "model_name", None)
        failed = next((m for m in chain if m.model_name == name), None)
        if isinstance(failed, _DeepSeek):
            return await failed.try_again(exc)
        if not is_temporary(exc):
            return False
        # Nobody comes after the last one, so that one is always asked.
        if _is_silent(exc) and isinstance(failed, _Gemini) and failed is not chain[-1]:
            failed.silent = True
        waiting()
        return True

    return FallbackModel(*chain, fallback_on=next_one)


def chat_model(wanted: str | None = None, waiting: Callable[[], None] = lambda: None) -> Model:
    """For one answer in the chat. A model that is not offered (any more) gives the default.

    `waiting` is called each time the answer has to wait for a busy model.
    """
    if get_settings().ai_mode == "offline":
        return build_offline_model()
    chosen = [DEEPSEEK] if wanted == DEEPSEEK else []
    return _in_order(list(dict.fromkeys(chosen + model_order.CHAT)), waiting)


def mcp_model() -> Model:
    """For one answer to a connected app."""
    if get_settings().ai_mode == "offline":
        return build_offline_model()
    return _in_order(model_order.MCP, lambda: None)


def next_try(model: Model) -> None:
    """Before the same answer is started again with the same models. DeepSeek may be asked once
    more. Models that were silent are still passed over, but never all of them."""
    if not isinstance(model, FallbackModel):
        return
    others = []
    for one in model.models:
        if isinstance(one, _DeepSeek):
            one.left = max(one.left, 1)
            one.patience = max(one.patience, PATIENCE_BACKUP)
        else:
            others.append(one)
    if others and all(isinstance(one, _Gemini) and one.silent for one in others):
        others[-1].silent = False


async def ask_utility[T](
    instructions: str,
    content,
    output_type: type[T] = str,
    seconds: float = 60,
    *,
    retry_temporary: bool = False,
) -> T | None:
    """One small background task. Returns None offline or on failure; callers have a plan B. With
    `retry_temporary`, quota and server errors are raised, and the caller logs them."""
    settings = get_settings()
    if settings.ai_mode == "offline":
        return None
    try:
        agent = Agent(
            _one(settings.utility_model), output_type=output_type, instructions=instructions
        )
        async with asyncio.timeout(seconds):
            return (await agent.run(content)).output
    except Exception as exc:
        if retry_temporary and (is_temporary(exc) or isinstance(exc, TimeoutError)):
            raise
        log.exception("utility model failed")
        return None


def explain_failure(exc: Exception) -> str:
    """Turn a model error into something the user can act on."""
    # DeepSeek has a key and limits of its own, so its reasons would only hide those of the others.
    causes = [c for c in _causes(exc) if getattr(c, "model_name", None) != DEEPSEEK]
    causes = causes or _causes(exc)
    if _any_busy(causes):
        return "The AI provider is not responding. Try again in a minute."
    codes = {c.status_code for c in causes if isinstance(c, ModelHTTPError)}
    if 429 in codes:
        return "The free AI quota is used up for now. Wait a minute and try again."
    if codes & {401, 403}:
        return "The AI provider rejected the API key. Check GEMINI_API_KEY in your .env file."
    return "Something went wrong while writing this answer. Try again."
