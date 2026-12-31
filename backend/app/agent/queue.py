"""The queue for a provider with limits. They count for all users together, so the queue does too."""

import asyncio
import time
from collections import deque
from collections.abc import Callable

MINUTE = 61  # seconds, a little more than the provider counts


class Queue:
    """Lets `at_once` requests run, and `per_minute` start in any minute. First come, first served.

    It lives in memory, so it is right as long as the API runs as one process, as in the Dockerfile.
    """

    def __init__(self, per_minute: int, at_once: int):
        self._per_minute = per_minute
        self._places = asyncio.Semaphore(at_once)
        self._started: deque[float] = deque()

    def _full_for(self) -> float:
        """Seconds until one more may start in this minute."""
        now = time.monotonic()
        while self._started and now - self._started[0] >= MINUTE:
            self._started.popleft()
        if len(self._started) < self._per_minute:
            return 0
        return MINUTE - (now - self._started[0])

    async def enter(self, waiting: Callable[[], None]) -> None:
        """Take a place, and give it back with `leave`. Calls `waiting` if there is none yet."""
        if self._places.locked() or self._full_for():
            waiting()
        await self._places.acquire()
        try:
            # The end of a minute is no event that someone could announce.
            while seconds := self._full_for():  # noqa: ASYNC110
                await asyncio.sleep(seconds)
        except BaseException:
            self._places.release()
            raise
        self._started.append(time.monotonic())

    def leave(self) -> None:
        self._places.release()
