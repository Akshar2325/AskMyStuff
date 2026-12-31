"""Emails that must arrive: notices about changes, and reset links. Whatever the mail server does, and
however many other emails are waiting. A stand-in replaces the server, with real threads in front."""

import asyncio
import datetime as dt
import threading
from urllib.parse import parse_qs, urlparse

import pytest
from sqlalchemy import select, update

from app.core import mail
from app.core.config import get_settings
from app.db.models import EmailCheck, SecurityNotice, User
from app.db.session import SessionLocal
from app.main import app
from app.two_step import notices, service
from tests.conftest import notices_sent
from tests.passkey_device import Device, add_passkey
from tests.test_email_check import due, visitor
from tests.test_two_step import (
    ACCOUNT,
    EMAIL,
    PASSWORD,
    change,
    clock,
    count,
    error,
    second_step,
    set_up_app,
    signed_in,
)

__all__ = ["clock"]  # a fixture

CODE = "is your AskMyStuff code"
RESET = "Choose a new AskMyStuff password"
ADDED = "A passkey was added"


class Post:
    """A mail server. Emails whose subject contains `slow` take until `go` is called."""

    def __init__(self):
        self.taken: list[tuple[str, str, str]] = []  # to, subject, plain text
        self.slow: str | None = None
        self.refuses = False
        self._go = threading.Event()

    def go(self) -> None:
        self._go.set()

    # What smtplib.SMTP does.
    def __call__(self, *_, **__):
        return self

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def starttls(self): ...

    def login(self, *_): ...

    def send_message(self, message) -> None:
        if self.slow and self.slow in message["Subject"]:
            self._go.wait(10)
        if self.refuses:
            raise ConnectionRefusedError
        text = message.get_body(preferencelist=("plain",)).get_content()
        self.taken.append((message["To"], message["Subject"], text))

    def subjects(self, to: str = EMAIL) -> list[str]:
        return [subject for receiver, subject, _ in self.taken if receiver == to]

    def token(self, number: int = -1) -> str:
        """Of the button in a notice."""
        links = [line for _, _, text in self.taken for line in text.split() if "/not-me?" in line]
        return parse_qs(urlparse(links[number]).query)["token"][0]


@pytest.fixture
def post(monkeypatch):
    post = Post()
    monkeypatch.setattr(get_settings(), "smtp_host", "smtp.example.org")
    monkeypatch.setattr(get_settings(), "smtp_from", "no-reply@example.org")
    monkeypatch.setattr("app.core.mail.smtplib.SMTP", post)
    yield post
    post.go()


@pytest.fixture
async def ann(make_client):
    """Signed up while there was no mail server. Her address was checked."""
    ann = await make_client(EMAIL)
    await change(update(User).values(email_verified_at=dt.datetime.now(dt.UTC)))
    return ann


async def until(ready) -> None:
    for _ in range(500):
        if ready():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("this did not happen within five seconds")


async def the_notice() -> SecurityNotice:
    async with SessionLocal() as db:
        return (await db.scalars(select(SecurityNotice))).one()


async def later(**by) -> None:
    """The next try is due that much earlier."""
    before = SecurityNotice.next_try_at - dt.timedelta(**by)
    await change(update(SecurityNotice).values(next_try_at=before))


# --- nobody can stand in the way ---


async def test_sign_ups_cannot_hold_up_a_notice_or_a_reset_link(ann, post, monkeypatch):
    """A thief fills the line with sign-ups, then adds a passkey."""
    monkeypatch.setattr(mail, "PATIENCE", 0.4)
    post.slow = CODE
    codes = [mail.send_verification(f"n{n}@example.com", "123456", "x") for n in range(30)]
    noise = asyncio.gather(*codes, return_exceptions=True)
    await asyncio.sleep(0.05)
    assert (await add_passkey(ann, Device())).status_code == 201
    await ann.post("/auth/forgot-password", json={"email": EMAIL})
    await asyncio.wait_for(notices_sent(), 2)
    await until(lambda: RESET in post.subjects())
    assert set(post.subjects()) == {ADDED, RESET} and len(post.taken) == 2
    await noise


async def test_a_change_does_not_wait_for_its_email(ann, clock, post):
    post.slow = "was"
    loop = asyncio.create_task(notices.send_forever())
    try:
        _, backup = await asyncio.wait_for(set_up_app(ann, clock), 5)
        await ann.post("/auth/sign-out")
        await ann.post("/auth/sign-in", json=ACCOUNT)
        assert (await second_step(ann, backup[0])).status_code == 200
        assert post.subjects() == []
        post.go()
        await until(lambda: len(post.taken) == 2)
        assert post.subjects() == ["An authenticator app was added", "A backup code was used"]
    finally:
        loop.cancel()
        await notices.finished()
    assert set(notices.NOTICES) == set(notices.Change.__args__)


# --- nothing is lost ---


async def test_a_notice_is_tried_again_with_a_new_button(ann, post, anonymous):
    post.refuses = True
    await add_passkey(ann, Device())
    await notices_sent()
    notice = await the_notice()
    assert (notice.sent_at, notice.tries) == (None, 1)
    # Not at once, and what the server did not take cannot be pressed later.
    post.refuses = False
    assert await notices.send_one() is False
    await later(minutes=1, seconds=1)
    tomorrow = dt.datetime.now(dt.UTC) + dt.timedelta(days=1)
    await change(update(SecurityNotice).values(expires_at=tomorrow))
    await notices_sent()
    assert post.subjects() == [ADDED] and (await the_notice()).sent_at
    assert (await the_notice()).token_hash != notice.token_hash
    # It went out late and still works for three days from then on.
    left = (await the_notice()).expires_at - dt.datetime.now(dt.UTC)
    assert dt.timedelta(days=2, hours=23) < left <= dt.timedelta(days=3)
    await later(days=1)
    assert await notices.send_one() is False
    pressed = await anonymous.post("/auth/not-me", json={"token": post.token()})
    assert pressed.status_code == 200


async def test_a_restart_loses_no_notice(ann, post, monkeypatch):
    """The API stops before the email goes out. The next one finds the notice when it starts."""
    await add_passkey(ann, Device())
    assert post.taken == []
    monkeypatch.setattr("app.main.setup_logging", lambda: None)
    async with app.router.lifespan_context(app):
        await until(lambda: post.subjects() == [ADDED])
    assert (await the_notice()).sent_at


async def test_a_shutdown_waits_for_the_email_that_is_on_its_way(ann, post):
    await add_passkey(ann, Device())
    post.slow = ADDED
    loop = asyncio.create_task(notices.send_forever())
    await until(lambda: notices._handing_over)
    loop.cancel()
    asyncio.get_running_loop().call_later(0.1, post.go)
    await notices.finished()
    # Otherwise the next start would send it again, and the first button would be dead.
    assert post.subjects() == [ADDED] and (await the_notice()).sent_at


async def test_an_address_that_refuses_mail_is_left_alone_after_a_while(ann, post):
    post.refuses = True
    await add_passkey(ann, Device())
    waits = []
    while await notices.send_one():
        notice = await the_notice()
        waits.append(round((notice.next_try_at - dt.datetime.now(dt.UTC)).total_seconds() / 60))
        await later(days=2)
    assert waits == [1, 5, 15, 60, 180, 360, 720, 1440, 1440] and post.taken == []
    # Longer than a day, so a mail account that sent too much today does not lose it.
    assert sum(waits[:8]) > 24 * 60
    # The row goes when it is too old.
    old = dt.datetime.now(dt.UTC) - dt.timedelta(seconds=1)
    await change(update(SecurityNotice).values(expires_at=old))
    await notices.send_one()
    assert await count(SecurityNotice) == 0


async def test_without_a_mail_server_nothing_is_collected(ann):
    await add_passkey(ann, Device())
    assert await count(SecurityNotice) == 0 and await notices.send_one() is False


async def test_a_reset_link_is_tried_again(ann, post, monkeypatch):
    monkeypatch.setattr(mail, "PAUSES", (0.05, 0.05, 0.05))
    post.refuses = True
    await ann.post("/auth/forgot-password", json={"email": EMAIL})
    await asyncio.sleep(0.08)
    post.refuses = False
    await until(lambda: post.subjects() == [RESET])
    await asyncio.sleep(0.2)
    assert post.subjects() == [RESET]
    # And not for ever.
    post.refuses = True
    await ann.post("/auth/forgot-password", json={"email": EMAIL})
    await until(lambda: not mail._trying)
    assert post.subjects() == [RESET]


# --- a full line is no broken mail server ---


async def sign_up(client, email: str):
    body = {"name": "Ann", "email": email, "password": PASSWORD}
    return await client.post("/auth/sign-up", json=body)


async def test_a_full_line_opens_no_account_without_a_check(post, monkeypatch):
    monkeypatch.setattr(mail, "PATIENCE", 0.5)
    post.slow = CODE
    async with visitor("10.0.0.1") as client:
        for_others = [mail.send_verification("x@example.com", "123456", "x") for _ in range(2)]
        noise = asyncio.gather(*for_others)
        await asyncio.sleep(0.05)
        made = await sign_up(client, "bob@example.com")
        assert made.status_code == 201 and made.json()["email_check_due"] is True
        assert await count(EmailCheck) == 0
        state = (await client.get("/auth/verify-email")).json()
        assert state["due"] and not state["sent"] and state["resend_in"] == 0
        assert (await client.get("/documents")).status_code == 403
        await noise

        # Emails that never went out do not count, so this can go on until the line is free.
        for _ in range(6):
            monkeypatch.setattr(mail, "PATIENCE", 0)
            again = await client.post("/auth/verify-email/resend")
            assert again.status_code == 200 and not again.json()["sent"] and again.json()["due"]
        monkeypatch.setattr(mail, "PATIENCE", 5)
        post.go()
        done = (await client.post("/auth/verify-email/resend")).json()
        assert done["sent"] and post.subjects("bob@example.com")

        # A mail server that fails is another matter: that must keep nobody out.
        post.refuses = True
        async with visitor("10.0.0.2") as other:
            assert (await sign_up(other, "eve@example.com")).json()["email_check_due"] is False


async def test_a_full_line_is_said_before_two_step_login(ann, post, monkeypatch):
    """This account is open and only wants a code. It stays open."""
    await change(update(User).values(email_verified_at=None))
    monkeypatch.setattr(mail, "PATIENCE", 0)
    post.slow = CODE
    noise = [mail._codes.submit(post._go.wait, 5) for _ in range(2)]
    refused = await ann.post("/auth/verify-email/start")
    assert (refused.status_code, error(refused)) == (503, "email_not_sent")
    assert not await due(ann) and await count(EmailCheck) == 0
    post.go()
    [job.result() for job in noise]


# --- after the press ---


async def test_older_changes_are_counted_after_a_press(ann, clock, post, anonymous):
    await add_passkey(ann, Device())
    await set_up_app(ann, clock)
    await ann.post("/security/backup-codes")
    await notices_sent()
    newest = {"token": post.token(-1)}
    assert (await anonymous.post("/auth/not-me", json=newest)).status_code == 200
    assert (await anonymous.get("/auth/new-password")).json()["older_changes"] == 2
    # The oldest one takes all of it back.
    oldest = {"token": post.token(0)}
    assert (await anonymous.post("/auth/not-me", json=oldest)).status_code == 200
    assert (await anonymous.get("/auth/new-password")).json()["older_changes"] == 0


@pytest.mark.parametrize("what", ["passkey", "app", "codes", "removal"])
async def test_a_change_that_is_under_way_does_not_survive_the_press(ann, clock, what):
    """The request found its session, then waits for the lock that the press holds."""
    key = (await add_passkey(ann, Device())).json()["passkey"]["id"]
    before = await count(service.Passkey)
    device = Device()
    options = (await ann.post("/security/passkeys/options")).json()
    begun = (await ann.post("/security/app")).json()
    code = clock.next_code(begun["secret"])
    requests = {
        "passkey": ann.post(
            "/security/passkeys", json={"name": "x", "credential": device.create(options)}
        ),
        "app": ann.post("/security/app/confirm", json={"setup": begun["setup"], "code": code}),
        "codes": ann.post("/security/backup-codes"),
        "removal": ann.delete(f"/security/passkeys/{key}"),
    }
    async with SessionLocal() as db:
        user = await db.scalar(select(User).with_for_update())
        waiting = asyncio.create_task(requests.pop(what))
        await asyncio.sleep(0.4)
        assert not waiting.done()
        await db.execute(service.delete(service.AuthSession).where(True))
        assert user
        await db.commit()
    answer = await waiting
    assert (answer.status_code, error(answer)) == (401, "unauthorized")
    assert await count(service.Passkey) == before and await count(service.AuthenticatorApp) == 0
    assert not await signed_in(ann)
    for other in requests.values():
        other.close()
