import math
import time
from collections import defaultdict, deque

from app.core.errors import AppError

_hits: dict[str, deque[float]] = defaultdict(deque)


def check_rate(
    key: str, limit: int, seconds: int = 60, refusal: tuple[str, str] | None = None
) -> None:
    """Sliding window, one minute by default, kept in memory because the API runs as one process.
    `refusal` is another error code with its own message."""
    now = time.monotonic()
    hits = _hits[key]
    while hits and now - hits[0] > seconds:
        hits.popleft()
    if len(hits) >= limit:
        wait = max(1, round(seconds - (now - hits[0])))
        amount, unit = (wait, "seconds") if wait < 120 else (math.ceil(wait / 60), "minutes")
        code, message = refusal or (
            "rate_limited",
            f"Too many requests. Try again in {amount} {unit}.",
        )
        headers, values = {"Retry-After": str(wait)}, {"amount": amount, "unit": unit}
        raise AppError(429, code, message, headers, values)
    hits.append(now)


def forget(key: str) -> None:
    """For limits on wrong tries: a right one starts the count again."""
    _hits.pop(key, None)


def reset() -> None:
    _hits.clear()
