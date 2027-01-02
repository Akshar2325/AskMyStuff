"""Messages to Discord about problems. A stand-in takes them."""

import json
import smtplib

import httpx
import pytest
from google.genai.errors import APIError
from pydantic_ai.exceptions import FallbackExceptionGroup, ModelHTTPError
from sqlalchemy.exc import OperationalError

from app import alerts
from app.core.config import get_settings
from app.core.logging import log
from app.main import app, v1

ERRORS, WARNINGS = "https://discord.test/errors", "https://discord.test/warnings"
PRIVATE = "The tenant is called Rosa"


@pytest.fixture
def discord(monkeypatch):
    """Every message as (channel, its text), in order."""
    sent = []
    settings = get_settings()
    monkeypatch.setattr(settings, "discord_errors_webhook", ERRORS)
    monkeypatch.setattr(settings, "discord_warnings_webhook", WARNINGS)
    monkeypatch.setattr(alerts, "_seen", {})

    def post(url, message):
        sent.append((url, json.dumps(message)))
        return True

    monkeypatch.setattr(alerts, "_post", post)
    monkeypatch.setattr(alerts._line, "submit", lambda task, *args: task(*args))
    alerts.start()
    yield sent
    alerts.stop()


@pytest.fixture
def clock(monkeypatch):
    class Clock:
        now = 1_000_000.0

    monkeypatch.setattr(alerts.time, "time", lambda: Clock.now)
    return Clock


def fail(error: Exception, message: str = "answer for an app failed") -> None:
    try:
        raise error
    except Exception:
        log.exception(message)


def busy() -> Exception:
    return ModelHTTPError(503, "gemini-3.5-flash-lite", {"error": PRIVATE})


def test_a_busy_ai_is_told_only_when_it_comes_back_and_then_once_an_hour(discord, clock):
    fail(busy())
    fail(busy())
    clock.now += alerts.WINDOW + 1  # those two are forgotten
    fail(busy())
    fail(busy(), "chat failed")
    assert discord == []
    fail(busy())
    [(channel, text)] = discord
    assert channel == WARNINGS and "overloaded" in text and "3 times" in text
    assert "503 ModelHTTPError gemini-3.5-flash-lite" in text and "over MCP" in text
    for _ in range(5):
        fail(busy())
    assert len(discord) == 1
    clock.now += alerts.HOUR
    for _ in range(3):
        fail(busy())
    assert len(discord) == 2 and "5 more since the last message" in discord[1][1]


def test_an_error_in_our_code_is_told_at_once_with_its_place(discord):
    fail(AttributeError("'NoneType' object has no attribute 'pages'"))
    [(channel, text)] = discord
    assert channel == ERRORS and "has no attribute 'pages'" in text


@pytest.mark.parametrize(
    ("error", "title", "times"),
    [
        (ModelHTTPError(401, "openai/gpt-oss-120b"), "AI key", 1),
        (ModelHTTPError(400, "gemini-3.8-flash", {"message": "API key not valid"}), "AI key", 1),
        (FallbackExceptionGroup("all", [busy(), ModelHTTPError(401, "x")]), "AI key", 1),
        (ModelHTTPError(429, "gemini-3.8-flash"), "quota", 3),
        (APIError(429, {"error": {"message": PRIVATE}}), "quota", 3),
        (OperationalError("SELECT 1", {"name": PRIVATE}, Exception(PRIVATE)), "database", 3),
        (smtplib.SMTPAuthenticationError(535, PRIVATE.encode()), "Emails cannot be sent", 1),
        (
            httpx.ConnectError(PRIVATE, request=httpx.Request("GET", "https://x.test/a")),
            "x.test",
            3,
        ),
        (TimeoutError(PRIVATE), "too long", 3),
        (ValueError(PRIVATE), "our code", 1),
    ],
)
def test_each_problem_has_its_reason_and_nothing_private(discord, error, title, times):
    for _ in range(times):
        assert discord == []
        fail(_again(error))
    [(_, text)] = discord
    assert title in text and "What to do" in text and PRIVATE not in text


def _again(error: Exception) -> Exception:
    """A new failure, as far as the listener can tell."""
    error.__dict__.pop("_heard", None)
    return error


def test_alert_pause_starts_only_after_delivery(discord, clock, monkeypatch):
    pending = []
    monkeypatch.setattr(alerts._line, "submit", lambda task, *args: pending.append((task, args)))
    post = alerts._post
    monkeypatch.setattr(alerts, "_post", lambda *_: False)

    fail(TypeError())
    fail(TypeError())
    [(task, args)] = pending
    pending.clear()
    task(*args)

    clock.now += alerts.DELIVERY_BACKOFF - 1
    fail(TypeError())
    assert pending == []
    clock.now += 1
    fail(TypeError())
    [(task, args)] = pending
    pending.clear()

    clock.now += alerts.HOUR
    fail(TypeError())
    assert pending == []
    monkeypatch.setattr(alerts, "_post", post)
    task(*args)
    fail(TypeError())
    assert len(discord) == 1 and pending == []


def test_warnings_without_an_error_and_people_who_leave_are_no_news(discord):
    log.warning("password reset link (no SMTP_HOST set)")
    fail(alerts.ClientDisconnect())
    fail(RuntimeError("No response returned."))
    assert discord == []


async def test_a_crash_in_a_request_is_told_once_with_its_address(discord, monkeypatch):
    monkeypatch.setattr("app.main.get_settings", lambda: 1 / 0)
    transport = httpx.ASGITransport(app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as visitor:
        assert (await visitor.get(f"{v1.prefix}/health")).status_code == 500
    [(channel, text)] = discord
    assert channel == ERRORS and "GET /api/v1/health" in text and "ZeroDivisionError" in text
    assert "app/main.py" in text and "Find it in the log of Render" in text


async def test_a_database_that_fills_up_is_told_once_a_day(discord, clock, monkeypatch):
    await alerts.check_database()
    assert discord == []
    monkeypatch.setattr(get_settings(), "database_limit_mb", 1)
    await alerts.check_database()
    await alerts.check_database()
    assert len(discord) == 1 and "almost full" in discord[0][1] and "of 1 MB" in discord[0][1]
    clock.now += alerts.DAY
    await alerts.check_database()
    assert len(discord) == 2


def test_one_channel_is_enough_and_none_is_silence(discord, monkeypatch):
    monkeypatch.setattr(get_settings(), "discord_warnings_webhook", "")
    for _ in range(3):
        fail(busy())
    assert [channel for channel, _ in discord] == [ERRORS]


def test_a_message_that_discord_refuses_is_logged_without_the_address(monkeypatch):
    answers = iter([httpx.Response(429), httpx.Response(204)])
    monkeypatch.setattr(alerts.time, "sleep", lambda _: None)
    monkeypatch.setattr(alerts.httpx, "post", lambda *_, **__: next(answers))
    assert alerts._post(ERRORS, {}) is True  # one more try
    told = []
    monkeypatch.setattr(alerts, "event", lambda message, **fields: told.append((message, fields)))

    def broken(*_, **__):
        raise httpx.ConnectError(f"cannot reach {ERRORS}")

    monkeypatch.setattr(alerts.httpx, "post", broken)
    assert alerts._post(ERRORS, {}) is False
    assert told == [("alert not sent", {"problem": "ConnectError"})]
