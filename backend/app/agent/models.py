"""Model router: Gemini first, then the fallbacks, or the offline model when there is no key."""

import asyncio
import logging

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
from pydantic_ai.providers.google import GoogleProvider
from pydantic_ai.providers.groq import GroqProvider
from pydantic_ai.settings import ModelSettings

from app.agent.offline import build_offline_model
from app.core.config import get_settings

log = logging.getLogger("askmystuff")

# A model that has said nothing for this long is given up for the next one. The provider's own
# limit is 20 minutes, which is longer than a whole turn may take.
SILENCE = ModelSettings(first_event_timeout=30)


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
    return GoogleModel(
        name, provider=GoogleProvider(api_key=settings.gemini_api_key), settings=SILENCE
    )


def _chain(names: list[str]) -> Model:
    models = [m for m in (_one(n.strip()) for n in names if n.strip()) if m]
    return models[0] if len(models) == 1 else FallbackModel(*models, fallback_on=is_temporary)


def chat_model() -> Model:
    settings = get_settings()
    if settings.ai_mode == "offline":
        return build_offline_model()
    return _chain([settings.chat_model, *settings.chat_fallback_models.split(",")])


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
    causes = exc.exceptions if isinstance(exc, FallbackExceptionGroup) else [exc]
    codes = {c.status_code for c in causes if isinstance(c, ModelHTTPError)}
    if 429 in codes:
        return "The free AI quota is used up for now. Wait a minute and try again."
    if codes & {401, 403}:
        return "The AI provider rejected the API key. Check GEMINI_API_KEY in your .env file."
    if any(code >= 500 for code in codes) or any(_is_silent(c) for c in causes):
        return "The AI provider is not responding. Try again in a minute."
    return "Something went wrong while writing this answer. Try again."
