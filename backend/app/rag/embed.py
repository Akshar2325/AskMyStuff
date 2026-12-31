"""Embeddings: Gemini when there is a key, otherwise a local word-hashing vector.

Vectors from different models are never compared. Each row stores its model name and search
filters on it.
"""

import asyncio
import hashlib
import math
from collections import Counter

from google import genai
from google.genai import errors, types
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential_jitter

from app.core.config import get_settings
from app.db.models import EMBED_DIM
from app.rag.text import terms

BATCH = 50
REQUEST_TIMEOUT = 60
QUESTION_TIMEOUT = 8


def _normalize(vector: list[float]) -> list[float]:
    length = math.sqrt(sum(v * v for v in vector)) or 1.0
    return [v / length for v in vector]


class LocalEmbedder:
    """Matches on shared words and word parts, not on meaning. Needs no network or quota."""

    model = "local-hash-v1"

    def _embed(self, text: str) -> list[float]:
        counts: Counter[str] = Counter()
        for term in terms(text):
            counts[term] += 1.0
            padded = f"^{term}$"
            for i in range(len(padded) - 2):
                counts[f"#{padded[i : i + 3]}"] += 0.25
        vector = [0.0] * EMBED_DIM
        for feature, count in counts.items():
            digest = hashlib.blake2b(feature.encode(), digest_size=8).digest()
            position = int.from_bytes(digest[:4]) % EMBED_DIM
            sign = 1 if digest[4] & 1 else -1
            vector[position] += sign * (1 + math.log(count) if count >= 1 else count)
        if not any(vector):
            vector[0] = 1.0  # cosine distance is undefined for a zero vector
        return _normalize(vector)

    async def embed_documents(self, title: str, texts: list[str]) -> list[list[float]]:
        return [self._embed(text) for text in texts]

    async def embed_query(self, question: str) -> list[float]:
        return self._embed(question)


def _is_temporary(exc: BaseException) -> bool:
    return isinstance(exc, errors.APIError) and (exc.code == 429 or exc.code >= 500)


class GeminiEmbedder:
    def __init__(self, api_key: str, model: str):
        self.model = model
        # Without a limit, one lost answer would hold up every file behind it.
        self._client = genai.Client(
            api_key=api_key, http_options=types.HttpOptions(timeout=REQUEST_TIMEOUT * 1000)
        )

    async def _embed(self, texts: list[str]) -> list[list[float]]:
        # One Content object per text gives one vector per text.
        response = await self._client.aio.models.embed_content(
            model=self.model,
            contents=[types.Content(parts=[types.Part(text=text)]) for text in texts],
            config=types.EmbedContentConfig(output_dimensionality=EMBED_DIM),
        )
        return [_normalize(e.values) for e in response.embeddings]

    @retry(
        retry=retry_if_exception(_is_temporary),
        wait=wait_exponential_jitter(initial=2, max=40),
        stop=stop_after_attempt(6),
        reraise=True,
    )
    async def _embed_patiently(self, texts: list[str]) -> list[list[float]]:
        return await self._embed(texts)

    async def embed_documents(self, title: str, texts: list[str]) -> list[list[float]]:
        vectors = []
        for i in range(0, len(texts), BATCH):
            batch = [f"title: {title} | text: {text}" for text in texts[i : i + BATCH]]
            vectors += await self._embed_patiently(batch)
        return vectors

    async def embed_query(self, question: str) -> list[float]:
        """One quick try. Someone is waiting, and search still finds words without a vector."""
        async with asyncio.timeout(QUESTION_TIMEOUT):
            return (await self._embed([f"task: search result | query: {question}"]))[0]


Embedder = LocalEmbedder | GeminiEmbedder


def get_embedder() -> Embedder:
    settings = get_settings()
    if settings.gemini_api_key:
        return GeminiEmbedder(settings.gemini_api_key, settings.embed_model)
    return LocalEmbedder()
