import time
from collections import defaultdict, deque

from app.core.errors import AppError

_hits: dict[str, deque[float]] = defaultdict(deque)


def check_rate(key: str, per_minute: int) -> None:
    """Sliding one-minute window, kept in memory because the API runs as one process."""
    now = time.monotonic()
    hits = _hits[key]
    while hits and now - hits[0] > 60:
        hits.popleft()
    if len(hits) >= per_minute:
        wait = max(1, round(60 - (now - hits[0])))
        raise AppError(
            429,
            "rate_limited",
            f"Too many requests. Try again in {wait} seconds.",
            {"Retry-After": str(wait)},
        )
    hits.append(now)


def reset() -> None:
    _hits.clear()
