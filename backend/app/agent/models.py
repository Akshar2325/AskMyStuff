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

from app.agent.offline import build_offline_model
from app.agent.queue import Queue
from app.core.config import get_settings
from app.core.logging import event

log = logging.getLogger("askmystuff")

# A model that has said nothing for this long is given up for the next one. The provider's own
# limit is 20 minutes, which is longer than a whole turn may take.
SILENCE = ModelSettings(first_event_timeout=30)

# Only writes answers in a chat. Search, titles and summaries stay with Gemini.
DEEPSEEK = "deepseek-v4.1-flash"
MEGASEEK_URL = "https://api.megaseek.dev/v1"
# It is often too busy, and says so only after 20 to 30 seconds. A good answer starts within 17.
TRIES = 3
PAUSE = 1  # seconds between two tries
SILENCE_DEEPSEEK = 20  # seconds
PATIENCE = 25  # seconds that one answer may stand in the queue, all its steps together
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


def is_busy(exc: Exception) -> bool:
    """Overloaded or silent, so the same question may work a moment later. A used up quota will
    not, and asking again would only use more of it."""
    causes = _causes(exc)
    codes = {c.status_code for c in causes if isinstance(c, ModelHTTPError)}
    return 429 not in codes and (
        any(code >= 500 for code in codes) or any(_is_silent(c) for c in causes)
    )


class _Gemini(GoogleModel):
    """Belongs to one answer, which asks the model again at each step."""

    silent = False  # said nothing in this answer. Each step would wait for it again

    @asynccontextmanager
    async def request_stream(self, *args, **kwargs):
        if self.silent:
            raise ModelConnectionError(self.model_name, "was silent before in this answer")
        async with super().request_stream(*args, **kwargs) as response:
            yield response


def _one(name: str) -> Model | None:
    settings = get_settings()
    if name.startswith("groq:"):
        if not settings.groq_api_key:
            return None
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
        if getattr(exc, "model_name", None) != self.model_name:
            return is_temporary(exc)
        if self.left:
            self.left -= 1
            status = getattr(exc, "status_code", None)
            event("model failed", model=DEEPSEEK, status=status, error=type(exc).__name__)
            self.waiting()
            await asyncio.sleep(PAUSE if self.left else 0)
        return True


def chat_models() -> list[str]:
    """What people can choose from in a chat. The first one is the default."""
    settings = get_settings()
    if settings.ai_mode == "offline":
        return []
    return [settings.chat_model, *([DEEPSEEK] if settings.megaseek_api_key else [])]


def _chain(names: list[str]) -> list[Model]:
    return [m for m in (_one(n.strip()) for n in names if n.strip()) if m]


def chat_model(wanted: str | None = None, waiting: Callable[[], None] = lambda: None) -> Model:
    """For one answer. A model that is not offered (any more) gives the default.

    `waiting` is called each time the answer has to wait for a busy model.
    """
    settings = get_settings()
    if settings.ai_mode == "offline":
        return build_offline_model()
    gemini = _chain([settings.chat_model, *settings.chat_fallback_models.split(",")])
    if wanted == DEEPSEEK and DEEPSEEK in chat_models():
        deepseek = _DeepSeek(
            DEEPSEEK,
            provider=OpenAIProvider(base_url=MEGASEEK_URL, api_key=settings.megaseek_api_key),
            # For each silence. The library's own limit would count the time in the queue too.
            settings=ModelSettings(timeout=SILENCE_DEEPSEEK, max_retries=0),
            # Not every service that speaks this protocol follows a "$ref" in the input of a tool.
            profile=ModelProfile(json_schema_transformer=InlineDefsJsonSchemaTransformer),
        )
        deepseek.waiting = waiting
        return FallbackModel(*[deepseek] * TRIES, *gemini, fallback_on=deepseek.try_again)

    def next_one(exc: Exception) -> bool:
        if not is_temporary(exc):
            return False
        if _is_silent(exc):
            for model in gemini[:-1]:  # nobody comes after the last one
                if isinstance(model, _Gemini) and model.model_name == exc.model_name:
                    model.silent = True
        waiting()
        return True

    return FallbackModel(*gemini, fallback_on=next_one)


async def ask_utility[T](
    instructions: str, content, output_type: type[T] = str, seconds: float = 60
) -> T | None:
    """One small background task. Returns None offline or on failure; callers have a plan B."""
    settings = get_settings()
    if settings.ai_mode == "offline":
        return None
    try:
        agent = Agent(
            _one(settings.utility_model), output_type=output_type, instructions=instructions
        )
        async with asyncio.timeout(seconds):
            return (await agent.run(content)).output
    except Exception:
        log.exception("utility model failed")
        return None


def explain_failure(exc: Exception) -> str:
    """Turn a model error into something the user can act on."""
    codes = {c.status_code for c in _causes(exc) if isinstance(c, ModelHTTPError)}
    if 429 in codes:
        return "The free AI quota is used up for now. Wait a minute and try again."
    if codes & {401, 403}:
        return "The AI provider rejected the API key. Check GEMINI_API_KEY in your .env file."
    if is_busy(exc):
        return "The AI provider is not responding. Try again in a minute."
    return "Something went wrong while writing this answer. Try again."
