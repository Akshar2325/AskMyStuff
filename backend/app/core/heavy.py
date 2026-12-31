"""One piece of heavy work at a time: reading a file, drawing a photo, making a PDF.

The server has 512 MB for everything, and two such things at once could end it, with every answer
that is being written. So they all wait in one line. Waiting takes no thread, or a few downloads
would hold up the files and the network of everyone else.
"""

import asyncio
from collections.abc import Callable

from app.core.errors import AppError

_place = asyncio.Semaphore(1)


async def alone[**P, T](work: Callable[P, T], *args: P.args, **kwargs: P.kwargs) -> T:
    """Runs it in a thread once nothing else heavy runs. The place is free again only when the
    thread is done, even if nobody waits for its result any more."""
    await _place.acquire()
    try:
        running = asyncio.ensure_future(asyncio.to_thread(work, *args, **kwargs))
    except BaseException:
        _place.release()
        raise
    running.add_done_callback(_done)
    return await asyncio.shield(running)


async def alone_soon[**P, T](work: Callable[P, T], *args: P.args, **kwargs: P.kwargs) -> T:
    """For someone who waits for it, so not for ever. The website's proxy gives up after 30
    seconds without a byte."""
    try:
        async with asyncio.timeout(25):
            return await alone(work, *args, **kwargs)
    except TimeoutError:
        raise AppError(503, "server_busy", "The server is busy. Try again in a moment.") from None


def _done(running: asyncio.Future) -> None:
    _place.release()
    if not running.cancelled():
        running.exception()  # or Python complains when nobody waited for it
