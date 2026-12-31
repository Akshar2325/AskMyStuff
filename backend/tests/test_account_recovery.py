"""Getting an account back from someone else, and never losing the way in: the "This wasn't me"
button, a checked address before two-step login, the last backup code, and links that work once."""

import asyncio
import datetime as dt
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from sqlalchemy import delete, select, update

from app.core.config import get_settings
from app.core.security import hash_token
from app.db.models import (
    AuthenticatorApp,
    AuthSession,
    BackupCode,
    EmailCheck,
    Passkey,
    PasswordReset,
    SecurityNotice,
    User,
)
from app.db.session import SessionLocal
from app.main import app
from app.two_step import codes, service
from tests.conftest import notices_sent
from tests.passkey_device import Device, add_passkey, use_passkey
from tests.test_production import browser, fake_web, go_through_google, google_keys, google_says
from tests.test_two_step import (
    ACCOUNT,
    EMAIL,
    change,
    clock,
    count,
    error,
    make_session_old,
    new_password,
    second_step,
    set_up_app,
    signed_in,
    two_step_on,
    warm_up,
)

__all__ = ["browser", "clock", "fake_web", "google_keys"]  # fixtures

NEW = ACCOUNT | {"password": "a new password"}


class Mailbox:
    """Everything the mail server took, for whoever can read this mailbox."""

    def __init__(self):
        self.works = True
        self.codes: list[str] = []
        self.links: list[str | None] = []  # of the emails with a code
        self.resets: list[str] = []
        self.notices: list[tuple[str, str]] = []  # title and token

    async def take_code(self, to, digits, link=None) -> bool:
        if self.works:
            self.codes.append(digits)
            self.links.append(link)
        return self.works

    async def take_reset(self, to, link) -> bool:
        self.resets.append(_token(link))
        return True

    async def take_notice(self, to, title, text, link) -> bool:
        assert urlparse(link).path == "/not-me"
        self.notices.append((title, _token(link)))
        return True

    async def button(self, title: str) -> str:
        """The token of the newest email with this title."""
        await notices_sent()
        return next(token for found, token in reversed(self.notices) if found == title)


def _token(link: str) -> str:
    return parse_qs(urlparse(link).query)["token"][0]


@pytest.fixture
def mailbox(monkeypatch) -> Mailbox:
    mailbox = Mailbox()
    monkeypatch.setattr(get_settings(), "smtp_host", "smtp.example.org")
    monkeypatch.setattr("app.api.email_check.send_verification", mailbox.take_code)
    monkeypatch.setattr("app.api.email_check.send_address_code", mailbox.take_code)
    monkeypatch.setattr("app.api.auth.send_reset_link", mailbox.take_reset)
    monkeypatch.setattr("app.two_step.notices.send_security_notice", mailbox.take_notice)
    return mailbox


@pytest.fixture
async def ann(make_client, mailbox):
    """She has checked her address."""
    ann = await make_client(EMAIL)
    done = await ann.post("/auth/verify-email", json={"code": mailbox.codes[-1]})
    assert done.status_code == 204
    return ann


@pytest.fixture
async def unchecked(make_client, mailbox):
    """An account from before addresses were checked. Anyone may have made it."""
    client = await make_client(EMAIL)
    await change(update(User).values(email_check_due=False, email_verified_at=None))
    await change(delete(EmailCheck))
    mailbox.codes.clear()
    mailbox.links.clear()
    return client


@pytest.fixture
async def someone():
    """Makes browsers that are signed in nowhere."""
    clients = []

    def make() -> httpx.AsyncClient:
        transport = httpx.ASGITransport(app=app)
        clients.append(httpx.AsyncClient(transport=transport, base_url="http://test/api/v1"))
        return clients[-1]

    yield make
    for client in clients:
        await client.aclose()


async def press(client, token: str) -> httpx.Response:
    return await client.post("/auth/not-me", json={"token": token})


async def sign_in(client, body=ACCOUNT) -> dict:
    return (await client.post("/auth/sign-in", json=body)).json()


# --- a checked address before the first method ---


async def test_two_step_login_needs_a_checked_address(unchecked, mailbox, clock):
    for path in ("/security/app", "/security/passkeys/options"):
        answer = await unchecked.post(path)
        assert (answer.status_code, error(answer)) == (403, "verify_first")
    sent = await unchecked.post("/auth/verify-email/start")
    assert sent.status_code == 200 and sent.json()["due"] is False
    assert sent.json()["resend_in"] > 55 and not sent.json()["expired"]
    # The account is open all the time, and the email has no button that a stranger could press.
    assert (await unchecked.get("/documents")).status_code == 200
    assert mailbox.links == [None]
    assert error(await unchecked.post("/auth/verify-email/start")) == "email_on_its_way"
    wrong = f"{(int(mailbox.codes[0]) + 1) % 10**6:06}"
    refused = await unchecked.post("/auth/verify-email", json={"code": wrong})
    assert error(refused) == "wrong_code"
    assert error(await unchecked.post("/security/app")) == "verify_first"
    right = await unchecked.post("/auth/verify-email", json={"code": mailbox.codes[0]})
    assert right.status_code == 204
    await set_up_app(unchecked, clock)
    assert (await add_passkey(unchecked, Device())).status_code == 201
    assert error(await unchecked.post("/auth/verify-email/start")) == "already_verified"


async def test_a_code_that_was_never_sent_checks_nothing(unchecked):
    answer = await unchecked.post("/auth/verify-email", json={"code": "123456"})
    assert error(answer) == "code_expired"
    assert error(await unchecked.post("/security/app")) == "verify_first"


async def test_an_email_that_fails_is_said_and_blocks_nothing(unchecked, mailbox):
    mailbox.works = False
    failed = await unchecked.post("/auth/verify-email/start")
    assert (failed.status_code, error(failed)) == (503, "email_not_sent")
    assert (await unchecked.get("/account")).json()["email_check_due"] is False
    assert await count(EmailCheck) == 0
    mailbox.works = True
    assert (await unchecked.post("/auth/verify-email/start")).status_code == 200


async def test_without_a_mail_server_nobody_is_asked_for_an_address(client, clock):
    await set_up_app(client, clock)
    assert (await add_passkey(client, Device())).status_code == 201


async def test_an_old_session_is_asked_to_prove_itself_first(unchecked):
    await make_session_old()
    assert error(await unchecked.post("/security/app")) == "proof_needed"


async def test_google_keeps_two_step_login_that_was_set_up_with_a_checked_address(
    unchecked, mailbox, clock, browser, google_keys, fake_web
):
    await unchecked.post("/auth/verify-email/start")
    await unchecked.post("/auth/verify-email", json={"code": mailbox.codes[0]})
    await set_up_app(unchecked, clock)
    fake_web(google_says())
    done = await go_through_google(browser)
    assert urlparse(done.headers["location"]).path == "/sign-in/two-step"
    assert await two_step_on(unchecked)


# --- "This wasn't me" ---


async def test_a_thief_with_the_password_is_thrown_out_for_good(ann, mailbox, someone, clock):
    thief, owner, phone = someone(), someone(), Device()
    await sign_in(thief)
    codes_of_thief = (await add_passkey(thief, phone)).json()["backup_codes"]
    await set_up_app(thief, clock)
    await ann.post("/auth/forgot-password", json={"email": EMAIL})
    token = await mailbox.button("A passkey was added")

    pressed = await press(owner, token)
    assert pressed.json() == {"new_password": True} and not await signed_in(owner)
    assert not await signed_in(thief) and not await signed_in(ann)
    # From this moment, and not only once the owner has typed a new password.
    late = someone()
    assert (await sign_in(late))["error"]["code"] == "bad_credentials"
    stolen = ACCOUNT | {"password": codes_of_thief[0]}
    assert (await sign_in(late, stolen))["error"]["code"] == "bad_credentials"
    assert error(await use_passkey(late, phone)) == "bad_passkey"
    reset = {"token": mailbox.resets[0], "password": "of the thief"}
    assert error(await late.post("/auth/reset-password", json=reset)) == "bad_link"

    waiting = (await owner.get("/auth/new-password")).json()
    assert waiting == {"has_password": True, "signs_in": False, "older_changes": 0}
    assert (await new_password(owner)).json() == {"account": None}
    assert (await sign_in(owner, NEW))["email"] == EMAIL
    assert not await two_step_on(owner)


async def test_methods_from_before_stay(ann, mailbox, someone, clock):
    """Reading the mailbox alone must not be enough to get rid of someone's second step."""
    laptop, reader = Device(), someone()
    await add_passkey(ann, laptop)
    await ann.post("/security/backup-codes")
    await set_up_app(ann, clock)
    token = await mailbox.button("New backup codes were made")
    assert (await press(reader, token)).status_code == 200
    await new_password(reader)
    # The app came after it and is gone. The passkey was there before.
    assert await sign_in(reader, NEW) == {"second_step": {"passkey": True, "app": False}}
    assert await count(BackupCode) == 0
    assert (await use_passkey(someone(), laptop)).status_code == 200


async def test_the_button_works_once_and_for_three_days(ann, mailbox, someone):
    await add_passkey(ann, Device())
    token = await mailbox.button("A passkey was added")
    async with SessionLocal() as db:
        notice = await db.scalar(select(SecurityNotice))
        assert notice.token_hash == hash_token(token)
        assert notice.changed_at == await db.scalar(select(Passkey.created_at))
        life = notice.expires_at - notice.changed_at
        assert dt.timedelta(days=2, hours=23) < life < dt.timedelta(days=3, seconds=5)
    await warm_up()
    answers = await asyncio.gather(*(press(someone(), token) for _ in range(4)))
    assert sorted(answer.status_code for answer in answers) == [200, 400, 400, 400]
    assert error(await press(someone(), token)) == "notice_over"
    assert error(await press(someone(), "")) == "notice_over"


async def test_an_old_button_changes_nothing(ann, mailbox, someone):
    await add_passkey(ann, Device())
    token = await mailbox.button("A passkey was added")
    await change(update(SecurityNotice).values(expires_at=dt.datetime.now(dt.UTC)))
    assert error(await press(someone(), token)) == "notice_over"
    assert await signed_in(ann) and await two_step_on(ann)
    # The loop that sends the next one clears it away.
    await add_passkey(ann, Device())
    await notices_sent()
    assert await count(SecurityNotice) == 1


async def test_a_thief_cannot_take_the_button_away(ann, mailbox, someone, clock):
    """He has the backup codes that came with his method, and changes the password with one."""
    thief, phone = someone(), Device()
    await sign_in(thief)
    backup = (await add_passkey(thief, phone)).json()["backup_codes"]
    token = await mailbox.button("A passkey was added")
    await sign_in(thief, ACCOUNT | {"password": backup[0]})
    await new_password(thief, "of the thief")
    assert (await use_passkey(thief, phone)).status_code == 200
    await thief.delete("/security/two-step")
    await set_up_app(thief, clock)
    assert (await press(ann, token)).status_code == 200
    assert not await signed_in(thief)
    await new_password(ann)
    assert (await sign_in(ann, NEW))["email"] == EMAIL
    # Every email since then is about something that is gone, except the one for the new password.
    assert await count(SecurityNotice) == 1


async def test_a_changed_password_can_be_taken_back(ann, mailbox, someone, clock):
    """Someone reads the mailbox, resets the password and sets up a second step of their own."""
    reader, owner = someone(), someone()
    await reader.post("/auth/forgot-password", json={"email": EMAIL})
    body = {"token": mailbox.resets[0], "password": "of the reader"}
    assert (await reader.post("/auth/reset-password", json=body)).status_code == 204
    await sign_in(reader, ACCOUNT | {"password": "of the reader"})
    await set_up_app(reader, clock)
    token = await mailbox.button("Your password was changed")
    assert (await press(owner, token)).status_code == 200
    assert not await signed_in(reader)
    await new_password(owner)
    assert (await sign_in(owner, NEW))["email"] == EMAIL


async def test_the_button_is_for_one_account(ann, make_client, mailbox, someone):
    await add_passkey(ann, Device())
    token = await mailbox.button("A passkey was added")
    bob = await make_client("bob@example.com")
    await bob.post("/auth/verify-email", json={"code": mailbox.codes[-1]})
    await add_passkey(bob, Device())
    assert (await press(someone(), token)).status_code == 200
    assert await signed_in(bob) and await two_step_on(bob)


async def test_the_button_does_nothing_for_other_sites(ann, mailbox, someone):
    await add_passkey(ann, Device())
    body = {"token": await mailbox.button("A passkey was added")}
    evil = {"Origin": "https://evil.example"}
    answer = await someone().post("/auth/not-me", json=body, headers=evil)
    assert error(answer) == "bad_origin" and await two_step_on(ann)


async def test_without_a_mail_server_no_button_is_kept(client):
    await add_passkey(client, Device())
    assert await count(SecurityNotice) == 0


# --- the last backup code ---


async def keep_one(code: str) -> None:
    async with SessionLocal() as db:
        user_id = await db.scalar(select(User.id))
        kept = codes.hash_backup_code(user_id, codes.as_backup_code(code))
        await db.execute(delete(BackupCode).where(BackupCode.code_hash != kept))
        await db.commit()


async def test_the_last_backup_code_is_kept_for_the_second_step(ann, clock, someone, mailbox):
    _, backup = await set_up_app(ann, clock)
    await keep_one(backup[0])
    browser = someone()
    code = ACCOUNT | {"password": backup[0]}
    refused = await browser.post("/auth/sign-in", json=code)
    assert (refused.status_code, error(refused)) == (409, "last_backup_code")
    assert (await browser.get("/auth/new-password")).status_code == 401
    # What the message says to do works.
    await browser.post("/auth/forgot-password", json={"email": EMAIL})
    body = {"token": mailbox.resets[0], "password": NEW["password"]}
    assert (await browser.post("/auth/reset-password", json=body)).status_code == 204
    assert "second_step" in await sign_in(browser, NEW)
    assert (await second_step(browser, backup[0])).json() == {"new_password": True}
    assert (await new_password(browser)).json()["account"]["email"] == EMAIL


async def test_two_backup_codes_at_once_leave_one(ann, clock, someone):
    _, backup = await set_up_app(ann, clock)
    async with SessionLocal() as db:
        user_id = await db.scalar(select(User.id))
        kept = [codes.hash_backup_code(user_id, codes.as_backup_code(c)) for c in backup[:2]]
        await db.execute(delete(BackupCode).where(BackupCode.code_hash.not_in(kept)))
        await db.commit()
    await warm_up()
    answers = await asyncio.gather(
        *(someone().post("/auth/sign-in", json=ACCOUNT | {"password": code}) for code in backup[:2])
    )
    assert sorted(answer.status_code for answer in answers) == [200, 409]
    assert await count(BackupCode) == 1


# --- a new password, once ---


async def test_a_reset_link_works_once_even_for_four_at_once(ann, mailbox, someone):
    await ann.post("/auth/forgot-password", json={"email": EMAIL})
    await warm_up()
    answers = await asyncio.gather(
        *(
            someone().post(
                "/auth/reset-password",
                json={"token": mailbox.resets[0], "password": f"password {n}"},
            )
            for n in range(4)
        )
    )
    assert sorted(answer.status_code for answer in answers) == [204, 400, 400, 400]


async def test_two_reset_links_at_once_do_not_block_each_other(ann, mailbox, someone):
    for _ in range(4):
        await ann.post("/auth/forgot-password", json={"email": EMAIL})
    await warm_up()
    answers = await asyncio.gather(
        *(
            someone().post(
                "/auth/reset-password", json={"token": token, "password": f"password {n}"}
            )
            for n, token in enumerate(mailbox.resets)
        )
    )
    # The first one ends the others.
    assert sorted(answer.status_code for answer in answers) == [204, 400, 400, 400]


async def test_a_new_password_after_a_backup_code_is_saved_once(ann, clock, someone):
    _, backup = await set_up_app(ann, clock)
    browser = someone()
    await browser.post("/auth/sign-in", json=ACCOUNT | {"password": backup[0]})
    await warm_up()
    answers = await asyncio.gather(*(new_password(browser, f"password {n}") for n in range(4)))
    assert sorted(answer.status_code for answer in answers) == [200, 401, 401, 401]
    assert await count(PasswordReset) == 0 and await count(AuthSession) == 0


# --- wrong codes ---


async def test_wrong_codes_count_for_a_day(ann, clock, someone):
    secret, _ = await set_up_app(ann, clock)
    async with SessionLocal() as db:
        user_id = await db.scalar(select(User.id))
        # All at once: counting after checking would let more through.
        await warm_up()

        async def guess() -> bool | str:
            async with SessionLocal() as own:
                try:
                    return await service.check_app_code(own, user_id, "000000")
                except Exception as refused:
                    return refused.code

        tries = await asyncio.gather(*(guess() for _ in range(25)))
        assert tries.count(False) == 20 and tries.count("wrong_codes_today") == 5
    yesterday = dt.datetime.now(dt.UTC) - dt.timedelta(hours=24, minutes=1)
    await change(update(AuthenticatorApp).values(wrong_since=yesterday))
    browser = someone()
    await sign_in(browser)
    assert (await second_step(browser, clock.next_code(secret))).status_code == 200
