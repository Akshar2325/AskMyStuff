import math
import time
from collections import defaultdict, deque

from app.core.errors import AppError

_hits: dict[str, deque[float]] = defaultdict(deque)
MANY_KEYS = 10_000
LONGEST = 3600  # seconds, the longest window that is used


def seconds_left(key: str, limit: int, seconds: int = 60) -> int:
    """How long until `check_rate` would allow this again. 0 is now. It does not count."""
    now, hits = time.monotonic(), _hits.get(key, deque())
    while hits and now - hits[0] > seconds:
        hits.popleft()
    return max(1, round(seconds - (now - hits[0]))) if len(hits) >= limit else 0


def check_rate(key: str, limit: int, seconds: int = 60) -> None:
    """Sliding window, one minute by default, kept in memory because the API runs as one process."""
    if wait := seconds_left(key, limit, seconds):
        amount, unit = (wait, "seconds") if wait < 120 else (math.ceil(wait / 60), "minutes")
        raise AppError(
            429,
            "rate_limited",
            f"Too many requests. Try again in {amount} {unit}.",
            {"Retry-After": str(wait)},
            {"amount": amount, "unit": unit},
        )
    if len(_hits) >= MANY_KEYS:
        _drop_old()
    _hits[key].append(time.monotonic())


def check_rates(limits: list[tuple[str, int]], seconds: int = 60) -> None:
    """Several limits for one request. If one of them is used up, it counts for none."""
    # The longest wait first: if that one lets it through, the others do too.
    for key, limit in sorted(limits, key=lambda each: -seconds_left(*each, seconds)):
        check_rate(key, limit, seconds)


def uncount(key: str) -> None:
    """For something that was counted and then did not happen."""
    if hits := _hits.get(key):
        hits.pop()


def _drop_old() -> None:
    """Every address and email that was ever seen would stay here otherwise."""
    old = time.monotonic() - LONGEST
    for key in [key for key, hits in _hits.items() if not hits or hits[-1] < old]:
        del _hits[key]


def forget(key: str) -> None:
    """For limits on wrong tries: a right one starts the count again."""
    _hits.pop(key, None)


def reset() -> None:
    _hits.clear()
