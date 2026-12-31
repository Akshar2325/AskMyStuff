import math
import time
from collections import defaultdict, deque

from app.core.errors import AppError

_hits: dict[str, deque[float]] = defaultdict(deque)


def check_rate(key: str, limit: int, seconds: int = 60, message: str | None = None) -> None:
    """Sliding window, one minute by default, kept in memory because the API runs as one process."""
    now = time.monotonic()
    hits = _hits[key]
    while hits and now - hits[0] > seconds:
        hits.popleft()
    if len(hits) >= limit:
        wait = max(1, round(seconds - (now - hits[0])))
        when = f"{wait} seconds" if wait < 120 else f"{math.ceil(wait / 60)} minutes"
        raise AppError(
            429,
            "rate_limited",
            message or f"Too many requests. Try again in {when}.",
            {"Retry-After": str(wait)},
        )
    hits.append(now)


def forget(key: str) -> None:
    """For limits on wrong tries: a right one starts the count again."""
    _hits.pop(key, None)


def reset() -> None:
    _hits.clear()
