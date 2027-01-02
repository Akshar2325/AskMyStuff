"""Tells Discord when something goes wrong. The guide is docs/guide/discord-alerts.md.

It listens to the log, so whatever is logged with an exception can become a message. A passing
problem has to come back before anyone hears of it, and the same problem is told once an hour.

A message leaves our servers, so it says what broke and where, never what a person wrote: the text
of an exception can hold a question, a passage or a key. The full text stays in the log.

Try it: uv run python -m app.alerts
"""

import datetime as dt
import logging
import smtplib
import threading
import time
import traceback
from collections import deque
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

import httpx
from google.genai.errors import APIError
from pydantic_ai.exceptions import ModelConnectionError, ModelHTTPError, ModelRequestTimeout
from sqlalchemy import exc as db_errors
from sqlalchemy import text
from starlette.requests import ClientDisconnect

from app.core.config import BACKEND_DIR, get_settings
from app.core.logging import event, log, request_id
from app.db.session import SessionLocal

WINDOW = 10 * 60  # seconds in which a passing problem has to come back
OFTEN = 3  # times
HOUR, DAY = 60 * 60, 24 * 60 * 60
DELIVERY_BACKOFF = 30  # seconds before a new occurrence can trigger another delivery
FULL = 0.8  # of the database

RED, YELLOW = 0xC0392B, 0xF4D35E
OUR_CODE = BACKEND_DIR / "app"
# What these say is about our code, so it holds nothing of a person.
TELLING = (AttributeError, ImportError, NameError, TypeError)
# In plain words, what was going on when it was logged.
WHAT = {
    "answer for an app failed": "A question over MCP got no answer",
    "chat failed": "A question in the chat got no answer",
    "chat generation failed": "A question in the chat got no answer",
    "could not save partial answer": "An answer was not saved",
    "domain loop error": "The check of people's own domains",
    "email not sent": "An email was not sent",
    "follow-up failed": "The title, a note or other work after an answer",
    "google sign-in failed": "Someone could not sign in with Google",
    "ingest failed": "A file could not be processed, after 3 tries",
    "ingest failed, trying again": "A file was not processed yet, it is tried again",
    "no vector for this question, searching by words only": "A search found words, not meaning",
    "notice loop error": "The sending of security emails",
    "utility model failed": "A summary, a title or a scanned page",
    "worker loop error": "The queue of files",
}


@dataclass(frozen=True)
class Problem:
    key: str  # problems with the same key are one and the same
    title: str
    why: str
    todo: str
    serious: bool = True
    times: int = 1  # within WINDOW, before anyone hears of it
    pause: int = HOUR


@dataclass
class _Seen:
    times: deque[float] = field(default_factory=deque)
    told: float | None = None
    sending: bool = False
    retry_at: float = 0
    quiet: int = 0  # how often it happened since


_seen: dict[str, _Seen] = {}
_lock = threading.Lock()
_line = ThreadPoolExecutor(max_workers=1, thread_name_prefix="alerts")


# --- what went wrong ---


def _leaves(error: BaseException) -> Iterator[BaseException]:
    """One question can fail at several models, and each has a reason of its own."""
    if isinstance(error, BaseExceptionGroup):
        for each in error.exceptions:
            yield from _leaves(each)
    else:
        yield error


def _passed(error: BaseException, package: str) -> bool:
    frames = traceback.extract_tb(error.__traceback__)
    return any(f"/{package}/" in frame.filename for frame in frames)


def _status(error: BaseException) -> int | None:
    if isinstance(error, httpx.HTTPStatusError):
        return error.response.status_code
    return getattr(error, "status_code", None) or getattr(error, "code", None)


def _ai(error: BaseException) -> Problem | None:
    if isinstance(error, ModelConnectionError | ModelRequestTimeout):
        status = 503
    elif isinstance(error, ModelHTTPError | APIError):
        status = _status(error) or 0
    else:
        return None
    if status in (401, 403) or (status == 400 and "api key" in str(error).lower()):
        return Problem(
            "ai key",
            "An AI key does not work",
            "The AI provider refuses our key.",
            "Check GEMINI_API_KEY, GROQ_API_KEY and MEGASEEK_API_KEY in Render.",
        )
    if status in (413, 429):
        return Problem(
            "ai quota",
            "The free AI quota is used up",
            "More was asked than the plan of the AI provider allows for now.",
            "Wait. If it goes on for hours, the quota for the day is used up.",
            serious=False,
            times=OFTEN,
        )
    if status >= 500:
        return Problem(
            "ai busy",
            "The AI is overloaded",
            "The AI provider is busy or does not answer.",
            "Usually nothing. Look again in 10 minutes.",
            serious=False,
            times=OFTEN,
        )
    return None


def _database(error: BaseException) -> Problem | None:
    state = getattr(getattr(error, "orig", None), "sqlstate", None)
    if state in ("25006", "53100"):
        return Problem(
            "database full",
            "The database takes nothing new",
            "It is read-only or its disk is full.",
            "Open the Supabase dashboard and look at the size of the database.",
        )
    lost = isinstance(
        error, db_errors.OperationalError | db_errors.InterfaceError | db_errors.TimeoutError
    ) or getattr(error, "connection_invalidated", False)
    if lost or (isinstance(error, OSError) and _passed(error, "asyncpg")):
        return Problem(
            "database",
            "The database does not answer",
            "The API cannot reach Postgres, or has to wait too long for it.",
            "Open the Supabase dashboard. Is the project paused or restarting?",
            times=OFTEN,
        )
    return None


def _email(error: BaseException, message: str) -> Problem | None:
    if isinstance(error, smtplib.SMTPAuthenticationError):
        return Problem(
            "email login",
            "Emails cannot be sent",
            "The mail server refuses our login, so nobody gets a code or a reset link.",
            "Check SMTP_USER and SMTP_PASSWORD in Render.",
        )
    if message == "email not sent":
        return Problem(
            "email",
            "Emails are not sent",
            "The mail server is slow or refuses them.",
            "Look at the account of your email provider, for example at its daily limit.",
            times=OFTEN,
        )
    return None


def _service(error: BaseException) -> Problem | None:
    """Supabase Storage, Google sign-in, Custom Domain API."""
    if not isinstance(error, httpx.HTTPStatusError | httpx.TransportError):
        return None
    try:
        host = error.request.url.host
    except RuntimeError:  # httpx: this error has no request
        host = "another service"
    status = _status(error)
    if status and 400 <= status < 500 and status not in (408, 429):
        return Problem(
            f"refused {host}",
            f"{host} refuses a request",
            f"It answered {status}.",
            "Check its key or its settings in Render.",
        )
    return Problem(
        f"down {host}",
        f"{host} does not answer",
        "The service is busy, slow or down.",
        "Usually nothing. Look again in 10 minutes.",
        serious=False,
        times=OFTEN,
    )


def _place(error: BaseException) -> str | None:
    """The last line of our own code that the error passed."""
    for frame in reversed(traceback.extract_tb(error.__traceback__)):
        path = Path(frame.filename)
        if path.is_relative_to(OUR_CODE):
            return f"{path.relative_to(BACKEND_DIR)}:{frame.lineno} in {frame.name}"
    return None


def problem_of(error: BaseException, message: str, level: int = logging.ERROR) -> Problem:
    found = []
    for each in _leaves(error):
        known = _ai(each) or _database(each) or _email(each, message) or _service(each)
        if known:
            found.append(known)
    if found:
        return max(found, key=lambda problem: (problem.serious, -problem.times))
    if isinstance(error, TimeoutError | ConnectionError):
        return Problem(
            f"slow {message}",
            "Something took too long",
            "A part of the app or another service did not answer in time.",
            "Usually nothing. If it comes back, search the log.",
            serious=False,
            times=OFTEN,
        )
    bug = level >= logging.ERROR
    return Problem(
        f"bug {type(error).__name__} {_place(error)}",
        "An error in our code",
        "The code met a case it does not know.",
        "Give this message to your coding agent, with the lines of the log.",
        serious=bug,
        times=1 if bug else OFTEN,
    )


def exact(error: BaseException) -> str:
    lines = []
    for each in _leaves(error):
        parts = [str(_status(each) or ""), type(each).__name__]
        parts.append(str(getattr(each, "model_name", None) or ""))
        if orig := getattr(each, "orig", None):
            parts.append(type(orig).__name__)
        line = " ".join(part for part in parts if part)
        if isinstance(each, TELLING):
            line += f": {each}"
        lines.append(line[:200])
    return "\n".join(dict.fromkeys(lines))[:900]


# --- whether to tell, and telling it ---


def _due(problem: Problem, now: float) -> tuple[int, int] | None:
    """How often it happened in the last minutes, and unheard since the last message. None: wait."""
    with _lock:
        seen = _seen.setdefault(problem.key, _Seen())
        seen.times.append(now)
        while seen.times[0] < now - WINDOW:
            seen.times.popleft()
        paused = seen.told is not None and now - seen.told < problem.pause
        if seen.sending or now < seen.retry_at or paused:
            seen.quiet += 1
            return None
        if len(seen.times) < problem.times:
            return None
        recent, quiet = len(seen.times), seen.quiet
        seen.sending, seen.quiet = True, 0
        return recent, quiet


def tell(problem: Problem, facts: dict[str, str | None]) -> None:
    due = _due(problem, time.time())
    if due is None:
        return
    recent, quiet = due
    often = "Once" if recent == 1 else f"{recent} times in the last 10 minutes"
    if quiet:
        often += f", and {quiet} more since the last message"
    settings = get_settings()
    url = settings.discord_errors_webhook
    if not problem.serious:
        url = settings.discord_warnings_webhook or url
    message = _message(problem, facts | {"How often": often})
    try:
        _line.submit(_deliver, problem.key, quiet, url, message)
    except RuntimeError:
        _delivery_done(problem.key, quiet, sent=False)
        raise


def _deliver(key: str, quiet: int, url: str, message: dict) -> None:
    sent = False
    try:
        sent = _post(url, message)
    finally:
        _delivery_done(key, quiet, sent=sent)


def _delivery_done(key: str, quiet: int, *, sent: bool) -> None:
    with _lock:
        seen = _seen[key]
        seen.sending = False
        if sent:
            seen.told = time.time()
        else:
            seen.retry_at = time.time() + DELIVERY_BACKOFF
            seen.quiet += quiet + 1


def _message(problem: Problem, facts: dict[str, str | None]) -> dict:
    return {
        "username": "AskMyStuff",
        "allowed_mentions": {"parse": []},
        "embeds": [
            {
                "title": problem.title,
                "description": f"**Why:** {problem.why}\n**What to do:** {problem.todo}",
                "color": RED if problem.serious else YELLOW,
                "fields": [{"name": k, "value": v[:1000]} for k, v in facts.items() if v],
                "timestamp": dt.datetime.now(dt.UTC).isoformat(),
            }
        ],
    }


def _post(url: str, message: dict) -> bool:
    """Its own problems are only logged. An alert about a lost alert would go round in circles."""
    problem: object = None
    for pause in (2, 0):
        try:
            answer = httpx.post(url, json=message, timeout=10)
        except Exception as error:  # its text holds the address, and that is a secret
            problem = type(error).__name__
        else:
            if answer.is_success:
                return True
            problem = answer.status_code
            if problem != 429 and problem < 500:
                break  # a wrong address stays wrong
        time.sleep(pause)
    event("alert not sent", problem=problem)
    return False


class _Listener(logging.Handler):
    def emit(self, record: logging.LogRecord) -> None:
        try:
            error = record.exc_info[1] if record.exc_info else getattr(record, "cause", None)
            # People close a page in the middle of an upload. And a crash is logged twice: by us,
            # and by the server.
            gone = isinstance(error, ClientDisconnect) or str(error) == "No response returned."
            if error is None or gone or hasattr(error, "_heard"):
                return
            error._heard = True
            self._hear(record, error)
        except Exception as problem:
            event("alert not made", problem=type(problem).__name__)

    def _hear(self, record: logging.LogRecord, error: BaseException) -> None:
        message = record.getMessage()
        fields = getattr(record, "fields", {})
        what = WHAT.get(message)
        if message == "request failed":
            what = f"{fields.get('method')} {fields.get('path')}"
        elif "tool" in fields:
            what = f"The tool {fields['tool']}"
        request = request_id.get()
        tell(
            problem_of(error, message, record.levelno),
            {
                "What failed": what or message.strip().capitalize(),
                "Exact error": f"```\n{exact(error)}\n```",
                "Where in the code": next(filter(None, map(_place, _leaves(error))), None)
                or _place(error),
                "Find it in the log of Render": None if request == "-" else f"`{request}`",
            },
        )


_listener = _Listener(level=logging.WARNING)
_loggers = (log, logging.getLogger("uvicorn.error"))


def start() -> None:
    if get_settings().discord_errors_webhook:
        for logger in _loggers:
            logger.addHandler(_listener)


def stop() -> None:
    for logger in _loggers:
        logger.removeHandler(_listener)


async def check_database() -> None:
    """After each new file, because files are what fills it."""
    settings = get_settings()
    if not settings.discord_errors_webhook:
        return
    async with SessionLocal() as db:
        size = await db.scalar(text("SELECT pg_database_size(current_database())"))
    used = size / 1024 / 1024
    if used < settings.database_limit_mb * FULL:
        return
    tell(
        Problem(
            "database size",
            "The database is almost full",
            "Files with many pages take the most room.",
            "Delete files you do not need, lower MAX_PAGES or MAX_FILES, or take a bigger plan.",
            pause=DAY,
        ),
        {"Used": f"{used:.0f} of {settings.database_limit_mb} MB"},
    )


def _try() -> None:
    settings = get_settings()
    for name, channel, serious in (
        ("DISCORD_ERRORS_WEBHOOK", settings.discord_errors_webhook, True),
        ("DISCORD_WARNINGS_WEBHOOK", settings.discord_warnings_webhook, False),
    ):
        if not channel:
            print(f"{name} is not set")
            continue
        test = Problem(
            "test", "This is a test", "Someone ran the test.", "Nothing. It works.", serious
        )
        sent = _post(channel, _message(test, {}))
        print(f"{name}: {'sent, look at the channel' if sent else 'NOT sent, check the address'}")


if __name__ == "__main__":
    _try()
